# Daily feature backlog

The daily routine (see `docs/daily/routine.md`) reads this file every run, picks **one**
item, builds it, and updates its line in the same PR. Recep can reorder, add or strike
items by editing this file on `main`; the routine follows whatever is here.

Status values: `todo`, `in PR #N`, `done (PR #N)`, `dropped (reason)`, `blocked (reason)`.
Order is priority: the first `todo` that is feasible today wins, unless a smaller item
would clearly help more people.

## Rules for every item

- No paid infrastructure, no accounts/sign-up, no ads, no browser extension (Netflix etc.),
  no virtual browser, no public room lists.
- Works in all 6 languages (`i18n.test.ts` must pass), on phone and desktop.
- Nothing about names, chat text or video links goes to analytics.

## Items

| # | Item | Why | Status |
|---|------|-----|--------|
| 1 | **Subtitles**: load an `.srt` / `.vtt` / `.ass` file (or paste a subtitle URL) and show it over the video for everyone in sync. Parse locally, send the cues over the relay (stay under the 64 KB WS message cap: chunk or compress), show them on our own overlay so it works for YouTube iframe, HTML5 and file playback. Per-person on/off + size. | SyncUp has it; top request for films. | done (PR #78: file upload, sync, on/off, size) |
| 1b | **Subtitles, timing fix**: shift every line ±0.5 s for the whole room, for files that are a bit off. | Rest of item 1. | done (PR #80) |
| 1c | **Subtitles, part 3**: keep the room's subtitles (with their timing fix) in `RoomMemory` so they survive everyone leaving. | Rest of item 1. | done (PR #83) |
| 1d | **Subtitles, part 4**: paste a subtitle URL (needs CORS or a small server fetch; a server fetch must guard against SSRF: public hosts only, size cap, timeout). | Rest of item 1. | done (PR #86) |
| 2 | **YouTube playlists into the queue**: a `list=` link adds the playlist's videos to the queue (today: error `src.ytPlaylist`). Use the iframe API's `getPlaylist()` from a hidden player, no API key. Cap at ~50. | Fewer copy-pastes; music nights. | done (PR #81; `watch?v=…&list=` still opens one video) |
| 3 | **Queue voting**: anyone can upvote a queued item; the queue orders by votes, then by time added. Host lock still applies. Votes ride the existing `queue` relay message. | SyncUp has it; groups argue about what's next. | done (PR #87) |
| 4 | **Kick.com live streams**: `kick.com/<channel>` plays via `player.kick.com/<channel>`; live only, so sync = same channel, no seek (like Twitch live). | SyncUp has it; streamer audience. | done (PR #88; live only, no volume level: the embed has no API) |
| 5 | **Dailymotion**: play `dailymotion.com/video/<id>` / `dai.ly/<id>` with the Dailymotion player API (today: error `src.dailymotion`). | Popular in TR/FR. | blocked (since autumn 2026 Dailymotion answers 403 to every embed without a Player ID, made in a Dailymotion Studio account; needs Recep to create one and decide if it's OK) |
| 6 | **Picture-in-picture** for the video (HTML5/file) and a floating PiP of the people tiles where the browser has Document PiP (Chrome). | Watch while chatting in another tab. | done (PR #89: video link, shared file and screen share float; P key) |
| 6b | **People window**: the people tiles in a small always-on-top window (Document PiP: Chrome, Edge, Firefox 151+), with mic, camera and the room's play/pause. Works with YouTube too. | Rest of item 6. | done (PR #93) |
| 6c | **Subtitles in the floating video**: today our subtitle overlay stays on the page when the video floats. Check first that the browser draws a native `TextTrack` in its PiP window (Chrome may not); else float our own `<video>` plus overlay in a Document PiP window. YouTube and other iframes can't float (moving an iframe reloads it). | Rest of item 6. | done (PR #94: a Document PiP window with our own subtitle overlay) |
| 7 | **Keyboard shortcuts**: space play/pause, ←/→ seek 5 s, M mute mic, F fullscreen, `?` shows the list. Ignore when typing in chat. | Desktop power users. | done (PR #91: V is the microphone, M stays the video sound; S subtitles, J/L 10 s) |
| 8 | **Spotify (feasibility first)**: Spotify embeds play 30 s previews unless each listener is logged in to Premium in that browser. Investigate the iFrame API; build only if full tracks sync for logged-in users and others see a clear message. Otherwise mark `dropped`. | SyncUp lists it. | dropped (2026-12-25: Spotify's developer policy forbids syncing its recordings with video and playing one source to several listeners at once; full tracks also need Premium login in each browser, and developers report the embed API's `play()` starting the 30 s preview even then) |
| 9 | **SoundCloud sets / playlists into the queue** (today: error `src.scPlaylist`) via the widget's `getSounds()`. | Same as #2 for music. | done (PR #92; public sets, first 50 tracks) |
| 11 | **Check a link before it plays for everyone**: any https link we don't know is loaded as a video file for the whole room, so a normal web page (a film site, a news page) ends in "can't be played" for all. Test it first in a hidden `<video>` on the sender's side; if it isn't a video, keep the room on what it was watching and say so, offering screen share. | GA 12-26 Dec: 9 `player_error` for 11 `video_loaded` on direct links; every reason recorded so far is `unsupported`. | done (PR #96) |
| 12 | **Something to watch in one tap**: while nothing has played, show a few ready picks (short film, music, nature, live) that we know can be embedded. Fixed list in the repo, no API key; check each one still plays before shipping. No tracking of which title, only that a pick was used. | GA 12-26 Dec: a friend arrived for 21 people, only 13 loaded a video, 6 reached `watch_together`. | done (PR #97; no live pick, see 21) |
| 13 | **Wait for everyone**: when someone's video is buffering, pause the room until they catch up (with a time limit and a "go on without them" button), and start a new video only when everybody has it loaded. A room setting. Today the one who falls behind jumps ahead and misses that part. | Syncplay has a ready check; the most basic promise of watching together. | done (PR #100; on by default, 15 s at most; not for live streams, shared files or someone arriving mid-film) |
| 14 | **Tell me when my friend arrives**: with the tab in the background, a soft sound and a count in the tab title when someone joins or writes, plus a browser notification for those who allow it. Per-person off switch. | People wait alone after sending the link and switch tabs; today nothing calls them back. | todo |
| 15 | **Your rooms on the homepage**: the last few rooms opened in this browser (localStorage only), with one tap to go back in and a remove button. No account, nothing sent to the server. | Asked on the w2g forum ("Permanent rooms?", "Why can't I keep my rooms"); helps people come back. | todo |
| 16 | **Playback speed for the room**: 0.75x to 2x, the same for everyone, for YouTube, Vimeo and video files; hidden where the player can't (Twitch, Kick, SoundCloud, live). The catch-up maths must count the speed. | Long-running w2g request (22 posts); lectures and documentaries. | todo |
| 17 | **Links and chat that know the time**: a YouTube link with `t=` starts there (today the time is dropped), and a time typed in chat (`12:34`) becomes a button that jumps the room there. The player lock still applies. | Small; sharing "the good part" is common. | todo |
| 18 | **Stream links (`.m3u8`)**: play HLS with a lazy-loaded hls.js where the browser has no HLS of its own, with sound language and quality choice when the stream has them. Works only if the host allows other sites (CORS); say so clearly when not. | The w2g forum asks for its sound tracks; we already offer "Play" on `.m3u8` links in chat, but many browsers can't play them. | todo |
| 19 | **Shuffle and repeat**: shuffle the queue, repeat one video or the whole queue, for the room. | w2g requests (shuffle 12 posts, loop 17 posts); music rooms after the playlist import. | todo |
| 20 | **Push to talk**: a per-person setting where the microphone is open only while a key (or the mic button on a phone) is held. | w2g request (11 posts); keeps film sound and echo out of the call. | todo |
| 21 | **YouTube live streams**: the YouTube player syncs by position and never says it is live, so a live link gets a seek bar and catch-up jumps that make no sense. Detect live (no fixed length) and treat it like Twitch live; then add a live pick to item 12's suggestions. | Found while building item 12, which has no live pick for this reason. | todo |
| 10 | **Room data that outlives a room (Cloudflare D1)**: keep only data that must survive a restart or an empty room in D1 (SQLite): the room's last video, queue, subtitles and "Watched earlier" history (today `RoomMemory`, in memory, 24 h, lost on every deploy), and small daily server-side counts (rooms opened, peak peers, joins) as a backup to GA, with no names, chat text or links. Live sync, chat, presence and signaling stay in memory in `RoomManager`. **Hosting fit:** the app is one .NET container on the VPS (docker-compose, Traefik), not a Worker, so there is no D1 binding and no Durable Objects; the server would call the D1 REST API (`/accounts/{id}/d1/database/{id}/query`) over HTTPS with an API token. That is fine for a write when a room's video/queue changes (debounced) and a read when the first peer joins, never per sync tick. Build it like TURN: behind a small store interface, on only when `CloudflareD1__AccountId` / `DatabaseId` / `ApiToken` are set, otherwise today's in-memory `RoomMemory`; any D1 error or timeout falls back to memory and never blocks a join. Stay inside the free tier (100k row writes, 5M reads per day, enforced since 2026-09-01; prune rows older than 30 days). Not needed: scheduled watch parties already live in the invite link (`?at=`), and mixer/name settings stay in localStorage (no accounts). Simpler free alternative if Recep prefers: a SQLite file on a Docker volume on the VPS (no network hop, but tied to that one box). Do 1b's `RoomMemory` part on top of this if both are open. | Rooms keep their queue and history across deploys and empty rooms; real usage numbers that ad blockers can't hide. | blocked (Recep to choose: D1, which needs keys, or a SQLite file on the VPS) |
| — | YouTube Music links | Already accepted (`music.youtube.com` in `source.ts`). | done |
| — | Discord Activity | Recep wants to wait; **not for the routine**. | blocked (Recep's call) |

## Ideas the routine found

The routine may add rows here when it finds a real gap (a bug, a competitor feature,
an open finding in tests). It does not build its own idea on the same day it adds it.

| Item | Why | Status |
|------|-----|--------|
| **Arabic and Persian, right to left**: homepage and room in `ar` and `fa` (all strings, `dir="rtl"`, mirrored layout; the player timeline stays left to right), with hreflang and the switcher. | GA 1-27 Dec: Algeria, Iran and Iraq brought 37 of 121 sessions and 23 of 62 new users, nearly all on phones; they get English or French today. | idea (growth job, 2026-12-28) |
