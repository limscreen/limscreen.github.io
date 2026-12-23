# Trade ad poster

Posts your Roblox trade ads on Rolimons and RoUtility on a timer. It is one Python
file with nothing to install besides Python 3.9 or newer.

## Setup

1. Copy `config.example.json` to `config.json`.
2. Set `roblox_user_id` to the number in your Roblox profile's address.
3. Add your cookies:
   - **Rolimons:** sign in and verify on rolimons.com. Press F12, open Application
     (Storage in Firefox), then Cookies, and copy the value of `_RoliVerification`.
   - **RoUtility:** sign in on routility.io. Press F12, open Network, reload the page,
     click a request to `routility.io`, and copy the whole `Cookie` request header.
4. Edit `ads`. An item's id is the number in its Rolimons or Roblox address.

Neither site needs your `.ROBLOSECURITY` cookie. Never paste it here or anywhere else.

## Run

    python ad_poster.py --dry-run    show what would be sent, contact nobody
    python ad_poster.py --check      test the setup, post nothing
    python ad_poster.py --once       post one ad per site, then exit
    python ad_poster.py              keep posting until Ctrl+C

It only posts while it is running, so keep the window open and the computer awake.

## Ad options

| Field | Meaning |
|---|---|
| `offer` | 1 to 4 item ids. Repeat an id to offer several copies. |
| `request` | Item ids you want. |
| `tags` | any, demand, rares, robux, upgrade, downgrade, rap, wishlist, projecteds, adds. Items and tags together: 1 to 4. |
| `robux` | Robux you add to the offer. Optional. |
| `note` | Comment of up to 400 characters. RoUtility only. |
| `sites` | Leave out for both, or `["rolimons"]` or `["routility"]`. |

With several ads, each site takes them in turn. `interval_minutes` is 15 at the least.
The default of 30 makes 48 ads a day, which stays under Rolimons' daily limit
(reported as 55 to 60). RoUtility's limits are read from the site before each post.

RoUtility ads don't expire, so the script removes its own previous ad after posting a
new one. It leaves ads you posted by hand alone. Set `replace_old_ad` to `false` to
keep them all.

## Good to know

- Neither site documents this for scripts. The requests match what open-source browser
  extensions send, and a site update could break them.
- Rolimons can turn off trade ads for accounts that spam. Check each site's rules on
  automation; using this is at your own risk.
- Rolimons reportedly needs Roblox Premium and a public inventory to post ads.
- `config.json` holds your logins. Git ignores it; don't share it. You can use the
  `ROLIMONS_COOKIE` and `ROUTILITY_COOKIE` environment variables instead.
