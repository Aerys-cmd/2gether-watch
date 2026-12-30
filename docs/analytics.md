# Analytics (GA4)

What 2gether.watch measures, and what to set up in Google Analytics so the numbers show up in reports.
Everything is off unless `GoogleAnalytics__MeasurementId` is set.

**Privacy rule:** events carry counts and categories only. Never names, chat text, video links or room ids
in parameters (the room id is already in the page path; nothing else needs it).

## The funnel

| Step | Event | Where |
|---|---|---|
| 1. Landing | `page_view` (content group `home`) | homepage |
| 2. Room created | `room_created` | homepage "Start a room" |
| 3. In the room | `room_open` (`role` = creator / guest) | room |
| 4. Invite sent | `invite_opened`, `invite_copied`, `invite_shared`, `invite_qr_shown` | room |
| 5. Friend arrived | `first_peer_joined` | room |
| 6. Connected | `peer_connected` (or `peer_connect_failed`) | room |
| 7. Video picked | `video_loaded` | room |
| 8. Watched together | `watch_together` with `minutes` = 1, 5, 15, 30, 60, 120 | room |
| 9. Came back | user property `room_visits`, `room_open.returning` | room |

`room_session` is sent once per visit when the page closes, with the totals.

## Events

| Event | Parameters |
|---|---|
| `room_created` | `with_video`, `secs_on_page` (homepage), `blog_cta`: nav / side / form (started from a blog post) |
| `home_video_pasted` | (none) — pasted a link into the homepage box |
| `home_form_error` | `form`: start / join |
| `home_paste_clicked` | (none) — used the Paste button next to the homepage box |
| `home_demo_viewed` | `auto` (true: started playing when scrolled into view; false: pressed play, reduced motion) — once per visit |
| `pwa_install_offered` | `platform`: prompt (Chrome/Edge/Android install prompt available) / ios (Add to Home Screen steps shown) |
| `pwa_install_choice` | `outcome`: accepted / dismissed — answer to the browser's install dialog |
| `pwa_installed` | (none) — the browser installed the app |
| `pwa_launch` | (none) — the homepage was opened from the installed app (standalone); its page view also has `?source=pwa` |
| `room_join_by_id` | (none) — joined with a code from the homepage |
| `room_open` | `role`, `visits` (bucket), `returning`, `days_since_first` |
| `name_set` | `from_prompt` (first-visit name card or later rename) |
| `name_skipped` | (none) — closed the name card without a name |
| `invite_opened` | `where`: phone / desktop |
| `invite_copied`, `invite_qr_shown` | (none) |
| `invite_shared` | `via`: native / whatsapp / telegram |
| `watch_planned` | `hours_ahead` (start time chosen in "Plan for later") |
| `watch_calendar` | `kind`: google / ics |
| `first_peer_joined` | `role`, `wait_s` (seconds alone before someone came) |
| `peer_connected` | `route` (direct / relay / unknown), `turn_available`, `connect_s`, `late` (connected after being counted as failed) |
| `peer_connect_failed` | `turn_available`, `peers` — a peer that hasn't connected 20 s after it said hello |
| `peer_reconnecting` | (none) |
| `signaling_reconnect` | (none) — lost the server connection |
| `signaling_reconnected` | `offline_s` |
| `room_full`, `room_kicked` | (none) |
| `video_loaded` | `kind` (youtube / vimeo / twitch / kick / soundcloud / html5 / file), `via` (picker / pick: one of the ready suggestions, never which one / homepage / chat / history / queue / auto_next / file), `nth`, `peers` |
| `file_shared` | `peers`, `length_min`, `size_mb` — someone played a file from their device (streamed, never uploaded; no file name) |
| `file_share_failed` | `reason` (unsupported — no `captureStream`, e.g. iOS Safari / cant_play — the browser can't decode it) |
| `subtitles_loaded` | `format` (srt / vtt / ass), `kind` (the video's source kind), `peers`, `via` (file / link) — someone added subtitles for everyone (no file name, no link, no text) |
| `subtitles_failed` | `reason` (no_video / too_big / unreadable / bad_link / unreachable) |
| `subtitles_shifted` | `direction` (earlier / later / reset), `seconds` (the timing fix it ended on, absolute) — someone fixed the subtitle timing for everyone; one event per burst of presses (3 s quiet) |
| `queue_add` | `kind`, `length`, `via` (picker / chat / history) |
| `queue_vote` | `on` (true: voted, false: took the vote back), `votes` (the item's votes after it), `length` (queue length) |
| `playlist_add` | `count` (videos or tracks taken from the list, up to 50), `played` (yes: the first one started playing), `via` (picker / homepage) — a YouTube or SoundCloud playlist link went into the queue (no list id or link) |
| `watch_together` | `minutes`, `kind`, `peers`, `role` — counts only while the video plays and at least one peer is connected |
| `player_error` | `kind`, `reason` — `api_load` (the service's player script didn't load: network, blocker, country filter), YouTube `invalid` / `embed` / `removed` / `owner` / `other`, Vimeo `private` / `other`, Twitch `offline`, SoundCloud `track`, Kick `timeout`, HTML5 MediaError `aborted` / `network` / `decode` / `unsupported`, shared file `owner_left` / `reloaded`, else `unknown` |
| `link_rejected` | `via` (picker / homepage / chat / history), `action` (play / queue), `reason` (HTML5 MediaError, as in `player_error`) — a pasted direct link didn't open as a video, so the room never got it. Before this event existed, such links counted as `video_loaded` + `player_error` with `kind` html5 |
| `autoplay_blocked` | `kind` — the browser asked for a tap before playing |
| `media_on` | `kind` (mic / camera / screen), `peers` — first time per visit |
| `media_error` | `kind`, `reason` (denied / not_found / in_use / other) |
| `chat_sent` | `peers`, `has_link` |
| `reaction` | `emoji` |
| `mixer_open` | `where` (stage / people / more) — opened the sound mixer |
| `mixer_set` | `target` (video / voice), `change` (volume / mute) — first time per visit for each pair; never names who |
| `alerts_set` | `kind` (sound / notify), `on` (for notify: whether it ended up on, so false also means the browser said no), `where` (invite / mixer) — changed how a background tab calls them back |
| `alert_return` | `kind` (joined: someone arrived / message: only chat), `count` (arrivals and messages missed), `away_s` — came back to the room's tab after something happened there |
| `ui_feature` | `feature` (cinema / fullscreen / phone_fullscreen: the full screen button on a phone / pip: the video floated in picture-in-picture / pip_screen: someone's screen share floated / people_window: the people were floated in their own small window / shortcuts: the keyboard shortcuts list was opened) |
| `language_changed` | `from`, `to` (en / tr / es / pt / de / fr), `where` (home / room) — picked a language by hand |
| `room_lock`, `room_unlock`, `room_grant`, `room_revoke`, `room_transfer`, `room_kick` | (none) — host controls |
| `room_leave` | `peers` — pressed Leave |
| `room_session` | `role`, `duration_s`, `max_peers`, `had_video`, `reconnects`, `turn_available`, `together_s`, `watch_s`, `videos`, `chats`, `reactions`, `returning` |

**Names to avoid:** never call an event parameter `source`, `medium`, `campaign`, `term` or `content`. GA4 reads them as
campaign fields and changes the visit's traffic source (until 2026-12-28 rooms started from the blog sent
`source: "blog"`, so their visits showed up as source `blog` instead of e.g. `chatgpt.com`).

**User properties:** `room_visits` (1 / 2-3 / 4-9 / 10+ room visits in this browser) and `watched_together`
(yes / no). Kept in `localStorage` `2gw_stats`; GA only gets the bucket. `ui_lang` (en / tr / es / pt / de / fr) is
the language the page was shown in: homepage and blog from `<html lang>`, the room from its own choice (saved choice
`2gw_lang`, else the browser language). GA's built-in *Language* dimension is the browser setting, not what we showed.

**Page config:** every page view has `content_group` = home / room / blog / other, so all `/room/{id}` pages
add up to one row. Localized paths (`/tr`, `/es/…`, `/tr/blog`) count in the same group as the English page. Add `?ga_debug=1` to any URL to see that tab's events live in GA **Admin → DebugView**.

## One-time setup in GA (Admin)

Event parameters don't appear in standard reports until they are registered.

1. **Admin → Custom definitions → Create custom dimension** (scope *Event*):
   `role`, `via`, `kind`, `route`, `reason`, `feature`, `where`, `form`, `returning`, `with_video`, `has_link`, `minutes`, `to`, `platform`, `outcome`, `direction`.
   Scope *User*: `room_visits`, `watched_together`, `ui_lang`.
2. **Custom metrics** (scope *Event*, unit *Standard*, or *Seconds* where it says `_s`):
   `together_s`, `watch_s`, `duration_s`, `wait_s`, `connect_s`, `offline_s`, `max_peers`, `videos`, `chats`, `secs_on_page`,
   `length_min`, `size_mb`, `seconds`.
3. **Admin → Events → Mark as key event:** `room_created`, `first_peer_joined`, `watch_together`.
4. **Explore → Funnel exploration**, open funnel, steps:
   `room_created` → `invite_copied` *or* `invite_shared` → `first_peer_joined` → `video_loaded` → `watch_together` (minutes = 5).
   Break down by `role` or by session source.
5. **Explore → Cohort exploration** with inclusion `first_visit` and return criterion `room_open` for weekly
   retention; compare with the `watched_together` user property.

Custom definitions only apply to data from the day they are created; older events aren't backfilled.

## Visitors from AI assistants

GA4 puts ChatGPT, Perplexity, Gemini, Copilot, Claude and similar referrers in the built-in default channel
**AI Assistant** (Reports → Acquisition → Traffic acquisition, or the `Session default channel group` dimension in
an exploration); no custom channel group is needed. ChatGPT links also carry `utm_source=chatgpt.com`.
What those assistants read about the site comes from `/llms.txt`, `/llms-full.txt` and `/robots.txt`
(`Seo/AiDiscovery.cs`); keep its "Key facts" current when a feature ships.
