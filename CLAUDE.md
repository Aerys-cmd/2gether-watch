# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
# Run the app
dotnet run --project 2gether-watch

# Build (solution-level)
dotnet build 2gether-watch.sln

# Backend unit tests (xUnit)
dotnet test 2gether-watch.sln

# E2E tests (Playwright) — requires the app running on port 5000
cd frontend-tests
npm ci
npx playwright install --with-deps chromium
npm run test:e2e

# Single E2E test file
npx playwright test e2e/room.spec.js

# Svelte room app (rewrite in progress) — dotnet build also runs `npm run build` here
cd 2gether-watch/ClientApp
npm ci
npm run check   # svelte-check / TypeScript
npm test        # Vitest unit tests
npm run dev     # rebuild into wwwroot/app on change
```

## Architecture

**Stack:** ASP.NET Core 10 Razor Pages. The room (`/room/{id}`, `Pages/Room.cshtml`) is the Svelte 5 + Vite + TypeScript app in `2gether-watch/ClientApp`, built into `wwwroot/app/` (gitignored) by the `BuildClientApp` MSBuild target, or by the Dockerfile's Node stage with `-p:SkipClientAppBuild=true`. The old vanilla JS room was removed; `/classic/room/{id}` and `/next/room/{id}` redirect to `/room/{id}`. Privacy/Error still use `Pages/Shared/_Layout.cshtml` (Tailwind CDN). The blog (`/blog`, Turkish `/tr/blog`) has its own `Pages/Blog/_BlogLayout.cshtml` on design A tokens (`home.css` + `blog.css`); posts are Markdown in `Content/blog` (`tr/` for Turkish), scheduled by a future `date` (see `marketing/02-content/content-plan.md`). The room page renders the invite link's preview card (og/twitter tags): `Rooms/RoomPreview.cs` looks up the room's current video (RoomMemory) via YouTube/Vimeo/SoundCloud oEmbed, cached; only link-preview bots (User-Agent) wait for it. Text in the inviter's language from `?l=` (`Localization/RoomShareText.cs`). Absolute URLs (canonical, og, sitemap) come from `Request.PublicBaseUrl()`: `Site__PublicUrl` if set, else https for any non-local host.

**WebSocket signaling (`/ws`)** — `RoomManager` (singleton) is the entire backend. It maintains a `ConcurrentDictionary<roomId, Dictionary<peerId, WebSocket>>` protected by a single `Lock`. The server is a pure signaling relay; it never touches media. The text protocol is documented in the `RoomManager` class summary. `RoomControl` (per room, under the same lock) tracks the host: the first joiner, known by a secret per-browser key in `join:{room}|{key}` (localStorage `2gw_key`, never relayed); it can lock the player (then `sync`/`queue` changes from peers without control are dropped), grant/revoke control, transfer, and kick (10 min ban); the crown passes on after the host is gone 20 s. `RoomMemory` (singleton, in memory, 24 h TTL) watches relayed `sync`/`queue` messages and replays the room's last video (paused) and queue as `from:"server"` relays to the first peer into an empty room. It also keeps the room's last 50 videos (each once, most recent first) and sends them to every joiner as a `from:"server"` `history` relay ("Watched earlier" in the side panel and video sheet).

**WebRTC topology** — full mesh; each peer opens an `RTCPeerConnection` to every other peer. Max 10 peers per room (`RoomManager.MaxRoomSize`).

**Room ID validation** — `RoomValidation.RoomIdPattern()` (`[A-Za-z0-9_-]{1,64}`) is shared between `Room.cshtml.cs` (HTTP) and `RoomManager` (WebSocket). Update both sides together if the pattern changes.

**Deployment** — Docker image pushed to GHCR on release, deployed to a VPS behind Traefik via `docker-compose.yml`. Optional runtime config: `SaySift__PublicKey` and `GoogleAnalytics__MeasurementId`; both are disabled (script not rendered) when unset, including in local development. `CloudflareTurn__KeyId` + `CloudflareTurn__ApiToken` (or `CLOUDFLARE_TURN_KEY_ID` / `CLOUDFLARE_TURN_API_TOKEN`) enable TURN: `/api/ice-servers` mints short-lived Cloudflare TURN credentials server-side (`Turn/IceServerProvider.cs`) and falls back to STUN only when unset or on error. `Sentry__Dsn` (secret; `SENTRY_DSN` in compose) turns on error reporting to GlitchTip: the backend via `Sentry.AspNetCore`, the room via a lazy `@sentry/browser` chunk (`ClientApp/src/lib/errors.ts`) that posts envelopes to `/api/errors` (`Errors/ErrorTunnel.cs`), which swaps in the real DSN. The page only gets `data-errors="on"`; never render the DSN.

**Room app (ClientApp)** — `lib/signaling` (WS with backoff reconnect), `lib/rtc` (`Mesh`/`PeerLink`: perfect negotiation, four fixed transceiver lanes mic/camera/screen/screenAudio switched with `replaceTrack`, ICE restart on drop), `lib/player` (`SyncEngine` over YouTube/HTML5 adapters; all play/pause/seek go through our own controls), `lib/room/room.svelte.ts` (`Room`: reactive state, hello/chat/sync relay messages, "ghost" peers for 20 s so a reconnect isn't a leave + join). Its relay message types (`hello`, `chat`, `sync`, `rtc-*`) are not compatible with the legacy room. Tests reach it via `window.room2`; `frontend-tests/e2e/room.spec.js` covers it. The sound mixer (`lib/audio`, `components/Mixer.svelte`) is local to each listener: video level plus a level/mute per person (by name), saved in localStorage `2gw_mix`; voices use the `<audio>` element volume (keeps Chrome echo cancelling) and Web Audio gain only on iOS, where element volume is read-only; a shared screen's sound follows the video level. "Play a file from your device" (`lib/player/file.ts`): the sharer plays a blob URL in the Stage `<video>` and sends `captureStream()` on the screen/screenAudio lanes (a real screen share takes them over while on); the sync URL is `local:<token>?by=<clientId>&d=<s>&n=<name>`, peers show the stream with a clock-only adapter and their play/pause/seek reach the sharer through normal `sync` messages. Nothing is uploaded; `RoomMemory` forgets `local:` URLs. Hidden where `captureStream` is missing (Safari, incl. all iOS browsers; Firefox has it from 149); `room-file.spec.js` covers it. Subtitles (`lib/player/subtitles.ts`, `components/Subtitles.svelte`, CC button in the Stage controls): an .srt/.vtt/.ass file is parsed in the browser (UTF-8, UTF-16, or Windows-1254/1252 for old Turkish/Western files) and its cues go over the relay as `subs` messages in parts under 48 KB, with a revision so the newest load or removal wins; a newcomer gets them from the present peer with the lowest id; shown only while the video they were loaded for plays; a room-wide timing fix (±0.5 s steps, `offset` on the track) travels as a small `subs` message with `shift: true` and its own revision, so the cues aren't resent; show/hide and size are per listener (localStorage `2gw_subs`, key C). `RoomMemory` keeps the room's last complete track (its `subs` parts and latest timing fix, max 1 MB a room, 64 MB in all, least recently used dropped first; not for `local:` files) and replays it to the first person into the emptied room. `room-subtitles.spec.js` covers it. A YouTube playlist link (`youtubePlaylistId` in `lib/player/source.ts`; a watch link with `list=` stays one video) is read by a hidden, muted IFrame API player (`readYouTubePlaylist` in `lib/player/youtube.ts`, `getPlaylist()`, no API key, max 50) and goes into the queue in one change (`QueueEngine.addMany`); with nothing playing (or "Play now") the first one plays. `room-playlist.spec.js` covers it with a fake IFrame API. Queue voting (`QueueEngine.vote`, the pill on each queued row): an item's `votes` are its voters' per-tab `clientId`s and the list keeps most votes first (ties keep their order), all inside the normal `queue` message; each peer remembers its own votes and puts them back when a racing list without them wins, so simultaneous votes both count. A locked room hides the vote for peers without control (counts stay visible). GA events go through `lib/room/analytics.ts` and are no-ops without `gtag`; the full event list, parameters and the GA admin setup they need are in `docs/analytics.md` (update it when adding an event). Never send names, chat text or video links.

**Languages** — en, tr, es, pt (Brazilian), de, fr. Homepage: English at `/`, others at `/{lang}` (same `Pages/Index.cshtml`, strings in `Localization/HomeText.cs`, list in `Localization/SiteLanguage.cs`), all with hreflang + sitemap alternates; `/` sends a first-time visitor whose browser prefers another of these languages to its path (JS, skipped for bots, never once a choice is saved). The choice lives in localStorage `2gw_lang` (language links, switchers, and starting a room from a localized homepage set it). Room UI strings: `ClientApp/src/lib/i18n` (`en.ts` is the source; `t("key", { n })`, reactive, switcher in the header/More sheet); `i18n.test.ts` checks every language has every key and placeholder. Blog is en + tr only; other languages link to the English blog. Privacy/Error pages are English only.

**Homepage** — `Pages/Index.cshtml` is standalone (`Layout = null`, own SEO meta + JSON-LD, styles in `wwwroot/css/home.css`, design A tokens). "Start a room" can carry a pasted link as `/room/{id}?v=<url>`; the room loads it only for its creator (`sessionStorage` `2gw_created`) and strips the param. Hero/OG images in `wwwroot/img/home/` are real room screenshots with Big Buck Bunny (© Blender Foundation, CC BY 3.0: keep the credit). The link field is the first action (Paste button, YouTube thumbnail preview, button turns into "start with this video"); the demo (`wwwroot/video/home/demo-{lang}.webm/.mp4/.webp`, one per language) is a real two-peer room recorded with Playwright, laptop + phone. **PWA:** `wwwroot/manifest.webmanifest`, icons in `wwwroot/img/icons/`, head tags in `Pages/Shared/_Pwa.cshtml` (homepage + room); the homepage registers `wwwroot/sw.js`, which caches only `offline.html` and passes everything else to the network, and shows an install card (browser prompt, or the iOS Share steps). `frontend-tests/e2e/home.spec.js` covers it.

**E2E test strategy** — two-peer tests open two browser contexts and go through the real WS relay; state is read via `window.room2`. Playwright's Chromium allows autoplay by default, so tests that care about the real autoplay policy patch `HTMLMediaElement.prototype.play` in an init script.
