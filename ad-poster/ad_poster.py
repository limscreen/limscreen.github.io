#!/usr/bin/env python3
"""Posts your Roblox trade ads on Rolimons and RoUtility on a timer.

Needs Python 3.9+ and nothing else. Setup is in README.md.

    python ad_poster.py --check      test config and logins, post nothing
    python ad_poster.py --dry-run    show what would be sent, contact nobody
    python ad_poster.py --once       one ad per site, then exit
    python ad_poster.py              keep posting until Ctrl+C
"""
import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import quote

HERE = Path(__file__).resolve().parent
ROLIMONS_API = "https://api.rolimons.com"
ROUTILITY_API = "https://routility.io/api"
USER_AGENT = "trade-ad-poster/1.0"

MINUTE = 60
MIN_INTERVAL = 15  # Rolimons' own cooldown, in minutes
MAX_SIDE = 4
BACKOFF = [2, 5, 10, 20, 30]  # minutes to wait after 1, 2, 3... failures in a row

TAGS = {"any", "demand", "rares", "robux", "upgrade", "downgrade",
        "rap", "wishlist", "projecteds", "adds"}

# Rolimons error code -> (message, what to do)
#   stop: needs you, so posting there ends    skip: this ad is bad, try the next
#   number: wait that many minutes
ROLIMONS_ERRORS = {
    2: ("ad is invalid", "skip"),
    4: ("not verified; copy a fresh _RoliVerification cookie", "stop"),
    5: ("verification expired; copy a fresh _RoliVerification cookie", "stop"),
    14: ("daily ad limit reached", 30),
    7100: ("ad contains an invalid item", "skip"),
    7101: ("Roblox account is banned or deactivated", "stop"),
    7102: ("Rolimons has disabled trade ads for your account", "stop"),
    7104: ("an offered item is no longer in your inventory", "skip"),
    7105: ("cooldown is not over yet", 2),
    7108: ("Roblox Premium is required to post", "stop"),
    7109: ("your Rolimons wishlist is empty (needed for the wishlist tag)", "skip"),
    7111: ("requested value is more than 5x what you offer", "skip"),
}


class ConfigError(Exception):
    pass


class StopSite(Exception):
    """Only the user can fix this, so stop posting to the site."""


class SkipAd(Exception):
    """This ad can't be posted; the next one might be fine."""


class RetryLater(Exception):
    def __init__(self, message, seconds=None):
        super().__init__(message)
        self.seconds = seconds


class NoAnswer(Exception):
    """The connection failed, so the request may or may not have worked."""


def log(site, message):
    print(f"[{time.strftime('%H:%M:%S')}] {site}: {message}", flush=True)


# ---------------------------------------------------------------- HTTP

class NoRedirect(urllib.request.HTTPRedirectHandler):
    # Following a redirect would hand your login cookie to wherever it points.
    def redirect_request(self, *args, **kwargs):
        return None


_opener = urllib.request.build_opener(NoRedirect)


def request(method, url, cookie=None, body=None, headers=None):
    """Returns (status, parsed JSON or None, Retry-After seconds or None)."""
    all_headers = {"Accept": "application/json", "User-Agent": USER_AGENT, **(headers or {})}
    if cookie:
        all_headers["Cookie"] = cookie
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        all_headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=all_headers, method=method)
    try:
        with _opener.open(req, timeout=45) as res:
            status, raw, reply_headers = res.status, res.read(), res.headers
    except urllib.error.HTTPError as e:
        try:
            status, raw, reply_headers = e.code, e.read(), e.headers
        except OSError as err:
            raise NoAnswer(str(err)) from None
    except OSError as e:  # includes URLError and timeouts
        reason = str(getattr(e, "reason", e))
        if method == "GET":  # nothing was posted, so it's safe to retry soon
            raise RetryLater(f"no connection ({reason})") from None
        raise NoAnswer(reason) from None
    try:
        parsed = json.loads(raw)
    except ValueError:
        parsed = None
    wait = reply_headers.get("Retry-After", "")
    return status, parsed, int(wait) if wait.isdigit() else None


# ---------------------------------------------------------------- Rolimons

class Rolimons:
    name = "rolimons"

    def __init__(self, cfg, user_id):
        cookie = cfg["cookie"]
        self.cookie = cookie if "_RoliVerification=" in cookie else f"_RoliVerification={cookie}"
        self.user_id = user_id

    def inventory(self):
        # Rolimons also rescans your inventory here, which it wants before an ad.
        status, data, wait = request("GET", f"{ROLIMONS_API}/players/v1/playerassets/{self.user_id}")
        if status != 200 or not isinstance(data, dict):
            raise RetryLater(f"couldn't load your inventory (HTTP {status})", wait)
        assets = data.get("playerAssets")
        if not isinstance(assets, dict):
            raise RetryLater("Rolimons can't see your inventory; is it public on Roblox?")
        return {int(item): len(copies) for item, copies in assets.items()}

    def check(self):
        return f"sees {sum(self.inventory().values())} limiteds (the cookie is only tested when posting)"

    def body(self, ad):
        body = {
            "player_id": self.user_id,
            "offer_item_ids": ad["offer"],
            "request_item_ids": ad["request"],
            "request_tags": ad["tags"],
        }
        if ad["robux"]:
            body["offer_robux"] = ad["robux"]
        return body

    def post(self, ad, state):
        owned = self.inventory()
        missing = sorted({i for i in ad["offer"] if owned.get(i, 0) < ad["offer"].count(i)})
        if missing:
            raise SkipAd(f"you don't own enough copies of {missing}")
        status, data, wait = request(
            "POST", f"{ROLIMONS_API}/tradeads/v1/createad", self.cookie, self.body(ad))
        data = data if isinstance(data, dict) else {}
        if status in (200, 201) and data.get("success", True):
            return
        code = data.get("code")
        message, action = ROLIMONS_ERRORS.get(code, (data.get("message"), None))
        message = f"{message or 'post failed'} (HTTP {status}, code {code})"
        if action == "stop" or (action is None and status == 401):
            raise StopSite(message)
        if action == "skip":
            raise SkipAd(message)
        raise RetryLater(message, action * MINUTE if action else wait)


# ---------------------------------------------------------------- RoUtility

class Routility:
    name = "routility"

    def __init__(self, cfg, user_id):
        self.cookie = cfg["cookie"]
        self.replace_old_ad = cfg.get("replace_old_ad", True)

    def mine(self):
        status, data, wait = request("GET", f"{ROUTILITY_API}/ads/mine", self.cookie)
        if status == 401 or (status == 403 and data is not None):
            raise StopSite("not signed in; copy a fresh cookie from routility.io")
        if status == 403:
            raise StopSite("the site blocked the request (HTTP 403, not a login error)")
        if status != 200 or not isinstance(data, dict):
            raise RetryLater(f"couldn't load your ads (HTTP {status})", wait)
        return data

    def check(self):
        mine = self.mine()
        return (f"signed in, {len(mine.get('ads') or [])} ads up, "
                f"{mine.get('posted_24h', '?')}/{mine.get('daily_limit', '?')} posted in 24h")

    def body(self, ad):
        offering = [{"asset_id": str(i)} for i in ad["offer"]]
        if ad["robux"]:
            offering.append({"asset_id": f"robux-{int(time.time() * 1000)}", "robux": ad["robux"]})
        looking_for = [{"type": "tag", "tag": t} for t in ad["tags"]]
        looking_for += [{"asset_id": str(i)} for i in ad["request"]]
        return {"offering": offering, "looking_for": looking_for,
                "note": ad["note"], "show_as": "roblox"}

    def create(self, ad):
        url, body = f"{ROUTILITY_API}/ads/", self.body(ad)
        status, data, wait = request("POST", url, self.cookie, body)
        if status == 403 and isinstance(data, dict) and data.get("code") == "csrf":
            # The site's own page does this too: fetch a token, then retry once.
            _, csrf, _ = request("GET", f"{ROUTILITY_API}/auth/csrf", self.cookie)
            csrf = csrf if isinstance(csrf, dict) else {}
            token = next((csrf[k] for k in ("token", "csrf", "csrf_token", "csrfToken")
                          if csrf.get(k)), None)
            if token:
                status, data, wait = request("POST", url, self.cookie, body,
                                             {"X-CSRF-Token": str(token)})
        data = data if isinstance(data, dict) else {}
        if status in (200, 201):
            return
        message = f"{data.get('error') or 'post failed'} (HTTP {status})"
        if status == 401:
            raise StopSite("not signed in; copy a fresh cookie from routility.io")
        if status in (400, 422):
            raise SkipAd(message)
        raise RetryLater(message, wait)

    def post(self, ad, state):
        mine = self.mine()
        wait = (mine.get("next_post_at") or 0) - time.time()
        if wait > 0:
            raise RetryLater("cooldown is not over yet", wait + 5)
        limit = mine.get("daily_limit") or 0
        if limit and (mine.get("posted_24h") or 0) >= limit:
            raise RetryLater(f"daily limit of {limit} ads reached", 30 * MINUTE)
        before = {str(a.get("id")) for a in mine.get("ads") or []}

        unsure = None
        try:
            self.create(ad)
        except NoAnswer as e:
            unsure = e
        # RoUtility ads don't expire, so find the new one and take down our last.
        try:
            now_up = [str(a.get("id")) for a in self.mine().get("ads") or []]
        except (NoAnswer, RetryLater, StopSite):
            now_up = []
        new_id = next((i for i in now_up if i not in before), None)
        if unsure and not new_id:
            raise unsure
        old_id = state.get("last_ad_id")
        state["last_ad_id"] = new_id
        if self.replace_old_ad and new_id and old_id in before:
            try:
                status, _, _ = request(
                    "DELETE", f"{ROUTILITY_API}/ads/{quote(old_id, safe='')}", self.cookie)
            except NoAnswer:
                status = "no answer"
            if status not in (200, 202, 204, 404):
                log(self.name, f"couldn't remove your previous ad ({status}); remove it on the site")


SITES = {"rolimons": Rolimons, "routility": Routility}


# ---------------------------------------------------------------- config and state

def whole_number(value, what, minimum=0):
    if isinstance(value, bool) or not isinstance(value, int) or value < minimum:
        raise ConfigError(f"{what} must be a whole number, {minimum} or more")
    return value


def clean_ad(raw, number):
    where = f"ad #{number}"
    if not isinstance(raw, dict):
        raise ConfigError(f"{where} must be an object in {{ }}")
    ad = {}
    for side in ("offer", "request"):
        ids = raw.get(side, [])
        if not isinstance(ids, list):
            raise ConfigError(f"{where}: {side} must be a list of item ids")
        ad[side] = [whole_number(i, f"{where}: each {side} id", 1) for i in ids]
    ad["tags"] = raw.get("tags", [])
    if not isinstance(ad["tags"], list) or not all(isinstance(t, str) for t in ad["tags"]):
        raise ConfigError(f"{where}: tags must be a list of words")
    ad["tags"] = [t.lower() for t in ad["tags"]]
    unknown = set(ad["tags"]) - TAGS
    if unknown:
        raise ConfigError(f"{where}: unknown tags {sorted(unknown)}; use {sorted(TAGS)}")
    if not 1 <= len(ad["offer"]) <= MAX_SIDE:
        raise ConfigError(f"{where}: offer 1 to {MAX_SIDE} items")
    if not 1 <= len(ad["request"]) + len(ad["tags"]) <= MAX_SIDE:
        raise ConfigError(f"{where}: request items and tags together must be 1 to {MAX_SIDE}")
    ad["robux"] = whole_number(raw.get("robux", 0), f"{where}: robux")
    ad["note"] = str(raw.get("note", ""))[:400]
    ad["sites"] = raw.get("sites", list(SITES))
    if not isinstance(ad["sites"], list) or not ad["sites"] or set(ad["sites"]) - set(SITES):
        raise ConfigError(f"{where}: sites must be a list from {list(SITES)}")
    return ad


def load_config(path):
    try:
        raw = json.loads(path.read_text(encoding="utf-8-sig"))
    except FileNotFoundError:
        raise ConfigError(f"{path} is missing; copy config.example.json to config.json") from None
    except ValueError as e:
        raise ConfigError(f"{path} isn't valid JSON: {e}") from None
    if not isinstance(raw, dict) or not isinstance(raw.get("ads"), list) or not raw["ads"]:
        raise ConfigError("config needs a list of ads")
    config = {"ads": [clean_ad(ad, n) for n, ad in enumerate(raw["ads"], 1)], "sites": {}}
    config["user_id"] = whole_number(raw.get("roblox_user_id"), "roblox_user_id", 1)
    for name in SITES:
        site = raw.get(name) or {}
        if not site.get("enabled"):
            continue
        cookie = os.environ.get(f"{name.upper()}_COOKIE") or str(site.get("cookie") or "")
        cookie = cookie.strip()
        if cookie.lower().startswith("cookie:"):
            cookie = cookie[7:].strip()
        if not cookie or cookie.startswith("PASTE"):
            raise ConfigError(f"{name}: paste your cookie, or set enabled to false")
        if not cookie.isascii() or not cookie.isprintable():
            raise ConfigError(f"{name}: the cookie has odd characters (often a shortened '…' copy)")
        interval = whole_number(site.get("interval_minutes", 30), f"{name}: interval_minutes", MIN_INTERVAL)
        if not any(name in ad["sites"] for ad in config["ads"]):
            raise ConfigError(f"{name}: enabled, but no ad is set to post there")
        config["sites"][name] = {**site, "cookie": cookie, "interval": interval * MINUTE}
    if not config["sites"]:
        raise ConfigError("enable at least one site")
    return config


def load_state(path):
    try:
        state = json.loads(path.read_text(encoding="utf-8"))
        return state if isinstance(state, dict) else {}
    except (FileNotFoundError, ValueError):
        return {}


def save_state(path, state):
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(state, indent=2), encoding="utf-8")
    tmp.replace(path)


# ---------------------------------------------------------------- posting

def describe(ad):
    want = ad["tags"] + [str(i) for i in ad["request"]]
    robux = f" + {ad['robux']} R$" if ad["robux"] else ""
    return f"{', '.join(map(str, ad['offer']))}{robux} for {', '.join(want)}"


def run_site(site, ads, interval, state):
    """Posts the site's next ad and sets state["next_at"]. Returns True if posted."""
    ads = [ad for ad in ads if site.name in ad["sites"]]
    failures = state.get("failures", 0)
    try:
        for _ in ads:
            ad = ads[state.get("next_ad", 0) % len(ads)]
            try:
                site.post(ad, state)
            except SkipAd as e:
                state["next_ad"] = (state.get("next_ad", 0) + 1) % len(ads)
                log(site.name, f"skipped {describe(ad)}: {e}")
                continue
            state["next_ad"] = (state.get("next_ad", 0) + 1) % len(ads)
            state["failures"] = 0
            state["next_at"] = time.time() + interval
            log(site.name, f"posted {describe(ad)}; next in {interval // MINUTE} min")
            return True
        raise RetryLater("none of your ads could be posted", interval)
    except NoAnswer as e:
        # It may have posted, so wait a whole turn instead of risking a double.
        state["next_at"] = time.time() + interval
        log(site.name, f"no answer ({e}); trying again in {interval // MINUTE} min")
    except RetryLater as e:
        state["failures"] = failures + 1
        wait = e.seconds or BACKOFF[min(failures, len(BACKOFF) - 1)] * MINUTE
        state["next_at"] = time.time() + wait
        log(site.name, f"{e}; trying again in {max(1, round(wait / MINUTE))} min")
    return False


def main(argv=None):
    parser = argparse.ArgumentParser(description="Post trade ads on Rolimons and RoUtility.")
    parser.add_argument("--config", type=Path, default=HERE / "config.json")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="test config and logins, post nothing")
    mode.add_argument("--dry-run", action="store_true", help="print what would be sent")
    mode.add_argument("--once", action="store_true", help="post one ad per site, then exit")
    args = parser.parse_args(argv)
    try:
        config = load_config(args.config)
    except ConfigError as e:
        print(f"Config problem: {e}", file=sys.stderr)
        return 2
    sites = {n: SITES[n](cfg, config["user_id"]) for n, cfg in config["sites"].items()}

    if args.dry_run:
        for name, site in sites.items():
            for ad in config["ads"]:
                if name in ad["sites"]:
                    print(f"{name}: {json.dumps(site.body(ad))}")
        return 0

    if args.check:
        ok = True
        for name, site in sites.items():
            try:
                log(name, site.check())
            except (StopSite, RetryLater, NoAnswer) as e:
                ok = False
                log(name, f"problem: {e}")
        return 0 if ok else 1

    state_path = args.config.with_name("state.json")
    state = load_state(state_path)
    all_ok = True
    while sites:
        for name, site in list(sites.items()):
            site_state = state.setdefault(name, {})
            wait = site_state.get("next_at", 0) - time.time()
            if wait > 0:
                if args.once:
                    all_ok = False
                    log(name, f"not due for another {max(1, round(wait / MINUTE))} min")
                continue
            try:
                posted = run_site(site, config["ads"], config["sites"][name]["interval"], site_state)
                all_ok = all_ok and posted
            except StopSite as e:
                all_ok = False
                log(name, f"stopped: {e}")
                del sites[name]
            save_state(state_path, state)
        if args.once:
            break
        if sites:
            next_at = min(state[n]["next_at"] for n in sites)
            # Short naps, so a laptop waking from sleep catches up quickly.
            time.sleep(min(30, max(1, next_at - time.time())))
    return 0 if all_ok else 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("\nStopped.")
