# Weekly growth log

The weekly growth job (Mondays) reads GA4 and Search Console through the Windsor.ai connector,
picks 1-3 actions, and writes one entry here per week, newest first. Numbers are GA4 unless
marked GSC. "7d" = the 7 days before the run, "28d" = the 28 days before it.

## 2026-12-28

**Numbers (7d: 2026-12-21..27, last week in brackets)**

| Metric | 7d | 28d |
|---|---|---|
| Active users | 13 (25), 9 new (21) | 66 (62 new) |
| Sessions | 16 (48), 12 engaged (31) | 121 (88 engaged) |
| GSC clicks / impressions | 0 / 0 | 0 / 0 (no rows at all) |

Christmas week and very small numbers: read the direction, not the percentages.

New users by source 7d: direct 5, chatgpt.com 4 (Iraq, Türkiye, 2 in the Philippines). ChatGPT is still close to half;
its blog visitors over 28d land mostly on `/blog/best-watch-party-apps` (5 of 6 sessions).

Funnel 7d (events / users): `room_created` 6 / 5 → `invite_copied` 2 / 1 → `first_peer_joined` 6 / 4 →
`video_loaded` 3 / 3 → `watch_together` 0 (11 last week).

Health 7d: `peer_connected` 12, `peer_connect_failed` 0 (6 last week); `player_error` 4 (4 users), all html5 `unsupported`:
**every video loaded this week was a link that isn't a video file, and none of them played**.

**Findings**

1. People came together but nobody got to watch: all three loads were non-video links. The fix (#96, link check) is
   merged but newer than v1.10.0, so it isn't live; ready picks (#97) wait for review.
2. The page ChatGPT sends people to was out of date and partly wrong: "2026" in the title, Teleparty "no calls" and
   "no YouTube" (it has both, calls in Premium), Metastream "open source" (closed since Aug 2024), Kast listed as usable,
   and our own newer features missing.
3. Visits that started a room from the blog were re-labelled as source `blog`: the event sent a parameter named
   `source`, which GA4 takes as the campaign source. So the "blog (internal)" visits of last week include ChatGPT ones,
   and ChatGPT's share was undercounted.
4. TURN is still off in prod (`/api/ice-servers` returns STUN only).
5. Algeria, Iran and Iraq: 37 of 121 sessions and 23 of 62 new users in 28d, almost all phones, no Arabic or Persian UI.

**Actions**

- Rewrote `/blog/best-watch-party-apps` for 2027 (checked facts, who should pick what, FAQ data) and wrote its Turkish pair
  `/tr/blog/birlikte-film-izleme-uygulamalari` (goes live 2026-12-31). Fixed the wrong Teleparty/Kast claims in four other posts.
- Comparison tables in the blog wrap and keep the first column in view: on a phone only one column used to be visible.
- Blog "Start a room" no longer overwrites the traffic source.
- Backlog idea for the daily job: Arabic and Persian UI.

**Check next week:** ChatGPT sessions on the two comparison pages and `room_created` with `blog_cta` from them; source `blog`
gone; after the release, `link_rejected` against `video_loaded`, and `watch_together` back above 0.

## 2026-12-21 (first run)

**Numbers (7d: 2026-12-14..20)**

| Metric | 7d | 28d |
|---|---|---|
| Active users | 25 (21 new, 7 returning) | 74 (62 new, 12 returning) |
| Sessions | 48 (31 engaged) | 115 (83 engaged) |
| GSC clicks / impressions | 0 / 0 | 0 / 0 (site still not indexed) |

Sources 7d (sessions / new users): direct 18 / 11, chatgpt.com 13 / 9, blog (internal) 15 / 0, github 1 / 1.
ChatGPT brings almost half of the new users; Google brings none.

Top landing pages 7d: `/` 11, `/tr` 10, room links 17 (two rooms reused a lot), `/blog/best-watch-party-apps` 3.

Countries 7d: Türkiye, Switzerland, Iran, Italy, Algeria (all 4-15 sessions); mostly phones outside Türkiye.

Funnel 7d (events / users): `room_created` 17 / 9 → `invite_copied` 10 / 4, `invite_shared` 3 / 3 →
`first_peer_joined` 13 / 9 → `video_loaded` 28 / 8 → `watch_together` 11 / 4.

Health 7d: `peer_connected` 21, `peer_connect_failed` 6 (3 users), every one with `turn_available=false`;
`signaling_reconnect` 19 (14 on phones, likely app in background); `player_error` 22 (7 users) against
28 `video_loaded`: 10 of them on one desktop in Iran (YouTube is filtered there), html5 links failed in
Switzerland, Iran and Türkiye; `autoplay_blocked` 3 (YouTube on phones).

**Findings**

1. Prod has no TURN: `/api/ice-servers` returns STUN only, and `turn_available` is false on every
   connect event. About 1 in 4 peer connections fail, and without a relay nothing can fix them.
   Cloudflare TURN is free up to 1,000 GB a month; only Recep can create the key.
2. Almost one video error per loaded video, but `player_error` only had `kind`, so the cause (blocked
   country, owner forbids embedding, link that isn't a video file) can't be told apart.
3. Search still brings nobody (0 GSC impressions). ChatGPT is the growth channel that works today;
   llms.txt / llms-full.txt (PR #85) are live.

**Actions**

- `player_error` now carries `reason` (YouTube error code group, HTML5 MediaError, script didn't load,
  Vimeo private, Twitch offline, Kick timeout, shared file gone). No links or names. Next week: fix the
  biggest reason (e.g. a clearer message or fallback for embed-blocked YouTube or non-video links).
- For Recep: set `CloudflareTurn__KeyId` + `CloudflareTurn__ApiToken` on the server (see PR body).

**Check next week:** `peer_connect_failed` share after TURN, `player_error` by `reason`,
ChatGPT sessions, first GSC impressions.
