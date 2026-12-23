"""Runs the poster against a fake local copy of both sites: python -m unittest"""
import contextlib
import io
import json
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import ad_poster


class FakeSites(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, data, **headers):
        raw = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Length", str(len(raw)))
        for key, value in headers.items():
            self.send_header(key, value)
        self.end_headers()
        self.wfile.write(raw)

    def handle_any(self):
        s = self.server
        size = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(size)) if size else None
        s.seen.append((self.command, self.path, self.headers.get("Cookie"), body))
        if self.path in s.override:
            result = s.override[self.path]
            if result == "drop":
                self.close_connection = True
                return
            return self.reply(*result[:2], **(result[2] if len(result) > 2 else {}))
        if self.path.startswith("/players/v1/playerassets/"):
            return self.reply(200, {"success": True, "playerAssets": {"11": [1], "22": [2, 3]}})
        if self.path == "/tradeads/v1/createad":
            return self.reply(201, {"success": True})
        if self.path == "/api/ads/mine":
            return self.reply(200, {"ads": [{"id": i} for i in s.ads], "posted_24h": len(s.ads),
                                    "daily_limit": s.limit, "next_post_at": s.next_post_at})
        if self.path == "/api/auth/csrf":
            return self.reply(200, {"token": "tok"})
        if self.path == "/api/ads/" and self.command == "POST":
            if s.csrf and self.headers.get("X-CSRF-Token") != "tok":
                return self.reply(403, {"code": "csrf"})
            s.count += 1
            s.ads.append(f"ad{s.count}")
            return self.reply(200, {})
        if self.path.startswith("/api/ads/") and self.command == "DELETE":
            s.ads.remove(self.path.rsplit("/", 1)[1])
            return self.reply(200, {})
        self.reply(404, {})

    do_GET = do_POST = do_DELETE = handle_any


class PosterTest(unittest.TestCase):
    def setUp(self):
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), FakeSites)
        s = self.server
        s.seen, s.override, s.ads, s.count = [], {}, [], 0
        s.limit, s.next_post_at, s.csrf = 50, 0, False
        threading.Thread(target=s.serve_forever, daemon=True).start()
        self.addCleanup(s.server_close)
        self.addCleanup(s.shutdown)
        base = f"http://127.0.0.1:{s.server_port}"
        ad_poster.ROLIMONS_API, ad_poster.ROUTILITY_API = base, base + "/api"
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.config = {
            "roblox_user_id": 7,
            "rolimons": {"enabled": True, "cookie": "abc"},
            "routility": {"enabled": True, "cookie": "session=xyz"},
            "ads": [{"offer": [11], "tags": ["Any"], "note": "hi"},
                    {"offer": [22, 22], "request": [33], "robux": 500}],
        }

    def run_poster(self, *flags):
        path = self.dir / "config.json"
        path.write_text(json.dumps(self.config))
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            code = ad_poster.main(["--config", str(path), *flags])
        return code, out.getvalue()

    def state(self):
        return json.loads((self.dir / "state.json").read_text())

    def make_due(self):
        state = self.state()
        for site in state.values():
            site["next_at"] = 0
        (self.dir / "state.json").write_text(json.dumps(state))

    def bodies(self, path):
        return [b for m, p, _, b in self.server.seen if m == "POST" and p == path]

    def test_posts_right_ad_and_rotates_and_replaces(self):
        self.assertEqual(self.run_poster("--once")[0], 0)
        self.make_due()
        self.assertEqual(self.run_poster("--once")[0], 0)
        self.assertEqual(self.bodies("/tradeads/v1/createad"), [
            {"player_id": 7, "offer_item_ids": [11], "request_item_ids": [], "request_tags": ["any"]},
            {"player_id": 7, "offer_item_ids": [22, 22], "request_item_ids": [33],
             "request_tags": [], "offer_robux": 500}])
        first, second = self.bodies("/api/ads/")
        self.assertEqual(first, {"offering": [{"asset_id": "11"}], "note": "hi", "show_as": "roblox",
                                 "looking_for": [{"type": "tag", "tag": "any"}]})
        self.assertEqual(second["offering"][2]["robux"], 500)
        self.assertEqual(second["looking_for"], [{"asset_id": "33"}])
        self.assertEqual(self.server.ads, ["ad2"])

    def test_other_ads_are_never_deleted(self):
        self.server.ads = ["manual"]
        self.run_poster("--once")
        self.make_due()
        self.run_poster("--once")
        self.assertEqual(self.server.ads, ["manual", "ad2"])

    def test_cookies_only_go_to_their_own_site(self):
        self.run_poster("--once")
        for _, path, cookie, _ in self.server.seen:
            if path.startswith("/api/"):
                self.assertEqual(cookie, "session=xyz")
            elif "createad" in path:
                self.assertEqual(cookie, "_RoliVerification=abc")
            else:
                self.assertIsNone(cookie)

    def test_redirects_are_not_followed(self):
        self.server.override["/api/ads/mine"] = (302, {}, {"Location": "/stolen"})
        self.run_poster("--once")
        self.assertNotIn("/stolen", [p for _, p, _, _ in self.server.seen])

    def test_restart_respects_the_cooldown(self):
        self.run_poster("--once")
        code, out = self.run_poster("--once")
        self.assertEqual(code, 1)
        self.assertIn("not due", out)
        self.assertEqual(len(self.bodies("/tradeads/v1/createad")), 1)

    def test_dead_logins_stop_the_loop(self):
        self.server.override["/tradeads/v1/createad"] = (401, {"success": False, "code": 5})
        self.server.override["/api/ads/mine"] = (401, {})
        code, out = self.run_poster()  # returns only because both sites stopped
        self.assertEqual(code, 1)
        self.assertEqual(out.count("stopped:"), 2)

    def test_unowned_item_is_skipped(self):
        self.config["routility"]["enabled"] = False
        self.config["ads"][0]["offer"] = [99]
        code, out = self.run_poster("--once")
        self.assertEqual(code, 0)
        self.assertIn("skipped 99", out)
        self.assertEqual(self.bodies("/tradeads/v1/createad")[0]["offer_item_ids"], [22, 22])

    def test_daily_limit_waits_half_an_hour(self):
        self.server.override["/tradeads/v1/createad"] = (400, {"success": False, "code": 14})
        self.server.limit, self.server.ads = 1, ["x"]
        self.run_poster("--once")
        for site in self.state().values():
            self.assertAlmostEqual(site["next_at"] - time.time(), 1800, delta=10)
        self.assertEqual(self.bodies("/api/ads/"), [])

    def test_routility_cooldown_is_honoured(self):
        self.server.next_post_at = time.time() + 600
        self.run_poster("--once")
        self.assertEqual(self.bodies("/api/ads/"), [])
        self.assertAlmostEqual(self.state()["routility"]["next_at"] - time.time(), 605, delta=10)

    def test_csrf_retry(self):
        self.server.csrf = True
        self.assertEqual(self.run_poster("--once")[0], 0)
        self.assertEqual(self.server.ads, ["ad1"])

    def test_dropped_connection_waits_a_full_turn(self):
        self.server.override["/tradeads/v1/createad"] = "drop"
        self.server.override["/api/ads/"] = "drop"
        self.assertEqual(self.run_poster("--once")[0], 1)
        for site in self.state().values():
            self.assertAlmostEqual(site["next_at"] - time.time(), 1800, delta=10)

    def test_failed_read_retries_soon(self):
        self.server.override["/players/v1/playerassets/7"] = "drop"
        self.server.override["/api/ads/mine"] = "drop"
        self.assertEqual(self.run_poster("--once")[0], 1)
        for site in self.state().values():
            self.assertAlmostEqual(site["next_at"] - time.time(), 120, delta=10)

    def test_check_and_dry_run_never_post(self):
        self.assertEqual(self.run_poster("--check")[0], 0)
        self.assertEqual({m for m, _, _, _ in self.server.seen}, {"GET"})
        self.server.seen.clear()
        code, out = self.run_poster("--dry-run")
        self.assertEqual((code, self.server.seen), (0, []))
        self.assertNotIn("xyz", out)

    def test_bad_configs_are_explained(self):
        for change, expected in [
            ({"roblox_user_id": 0}, "roblox_user_id"),
            ({"ads": [{"offer": [], "tags": ["any"]}]}, "offer 1 to 4"),
            ({"ads": [{"offer": [11]}]}, "request items and tags"),
            ({"ads": [{"offer": [11], "tags": ["nope"]}]}, "unknown tags"),
            ({"rolimons": {"enabled": True, "cookie": "PASTE x"}}, "paste your cookie"),
            ({"rolimons": {"enabled": True, "cookie": "a", "interval_minutes": 5}}, "interval_minutes"),
        ]:
            with self.subTest(expected):
                original = dict(self.config)
                self.config.update(change)
                code, out = self.run_poster("--once")
                self.config = original
                self.assertEqual(code, 2)
                self.assertIn(expected, out)


if __name__ == "__main__":
    unittest.main()
