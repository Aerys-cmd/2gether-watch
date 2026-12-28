# 2gether Watch Content Plan — Phase 2 (from 2026-12-16)

Goal: more organic traffic. One post every 4 days, alternating Turkish and English (decided by Recep 2026-12-13). Q&A shape: H2s are the questions people search, and every post ends with an `## FAQ` (EN) or `## SSS` (TR) section whose H3 questions become FAQPage structured data.

## How scheduling works

- English posts: `2gether-watch/Content/blog/<slug>.md` → `/blog/<slug>`. Turkish posts: `Content/blog/tr/<slug>.md` → `/tr/blog/<slug>`.
- Front-matter: `title`, `description` (50-200 chars), `keyword`, `date` (publish day, UTC), `updated` (optional), `category` (`guide` | `compare` | `self-host`), `translation` (slug of the same post in the other language, optional), `image` (optional), `published`.
- A post whose `date` is in the future is hidden from the index, sitemap, RSS and related links until that day, with no redeploy. Its own URL works for review but says noindex.
- `BlogContentTests` fails CI on a bad front-matter, a one-way translation, or an internal `/blog/...` link to a missing post.
- The room UI is in Turkish too (since PR #64); Turkish posts name the Turkish buttons (Oda aç, Video seç, Aç, Sıraya ekle, Davet et) and link the homepage as `/tr`.
- Only link from a post to posts whose `date` is on or before its own, so a live page never points at a hidden draft.

## Schedule

| Date | Lang | Slug | Keyword | Type | Pair |
|---|---|---|---|---|---|
| 2026-12-16 | TR | arkadaslarla-online-film-izleme | arkadaşlarla online film izleme | guide | |
| 2026-12-18 | EN | rave-alternative | rave alternative iphone | compare | rave-alternatifi |
| 2026-12-20 | EN | virtual-movie-night | how to host a virtual movie night | guide | online-film-gecesi-nasil-yapilir |
| 2026-12-22 | TR | rave-alternatifi | rave alternatifi | compare | rave-alternative |
| 2026-12-24 | TR | uzak-mesafe-sevgiliyle-film-izleme | sevgiliyle uzaktan film izleme | guide | watch-movies-together-long-distance |
| 2026-12-26 | EN | kast-alternative | kast alternative | compare | kast-alternatifi |
| 2026-12-28 | EN | watch-youtube-together-without-discord | watch youtube together without discord | compare | discord-olmadan-birlikte-youtube-izleme |
| 2026-12-30 | EN | discord-watch-together-time-limit | discord watch together time limit | compare | discord-watch-together-sure-siniri |
| 2026-12-31 | TR | birlikte-film-izleme-uygulamalari | birlikte film izleme uygulaması | compare | best-watch-party-apps |
| 2027-01-01 | TR | watch2gether-alternatifi | watch2gether alternatifi | compare | watch2gether-alternative |
| 2027-01-03 | TR | kast-alternatifi | kast alternatifi | compare | kast-alternative |
| 2027-01-05 | EN | watch-twitch-together | watch twitch together | guide | |
| 2027-01-09 | TR | discord-olmadan-birlikte-youtube-izleme | discord olmadan birlikte youtube izleme | compare | watch-youtube-together-without-discord |
| 2027-01-11 | TR | discord-watch-together-sure-siniri | discord watch together süre sınırı | compare | discord-watch-together-time-limit |
| 2027-01-13 | EN | youtube-playlist-watch-party | watch youtube playlist together | guide | |
| 2027-01-17 | TR | online-film-gecesi-nasil-yapilir | online film gecesi | guide | virtual-movie-night |

### Competitor-alternative batch (added 2026-12-13)

Six extra `compare` posts sit between the every-4-days posts, so Dec 18 – Jan 11 has a post every 2 days. Facts checked 2026-12-13, re-check before each goes live:
- Rave: removed from the iPhone App Store Aug 2025; sued Apple in 5 countries May 2026; still on Android and Windows.
- Kast: kast.gg shows "Kast is joining the Amaze family" (Amaze operating deal, Apr 2025), no way to start a party. Competitors (Kosmi) call it shut down; no official statement seen, so posts don't say "shut down".
- Discord Watch Together: 180 min cap in a group, 30 min alone, then 10 min cool-down; per person, timer shared across servers (Discord help page).
- Watch2Gether: free version shows banner ads; PLUS removes them for you, PRO for everyone in your rooms. It DOES have webcams (up to 10) and desktop screen share, so never claim it has no calls. The "ad-free w2g alternative" angle went into the existing `watch2gether-alternative` / `watch2gether-alternatifi` pages instead of a new page, to avoid two pages competing for the same keyword. The w2g rows in best-watch-party-apps, watch2gether-vs-teleparty and free-watch-party-app were corrected the same day.
- Playlist links work in the room since PR #81 / #92 (YouTube, SoundCloud).

### Facts re-checked 2026-12-28 (best-watch-party-apps refresh)

ChatGPT sends most of its blog visitors to `best-watch-party-apps`, so keep that page right first. Sources: each app's own site, support page or Chrome Web Store listing.
- Teleparty: free plan syncs Netflix, Disney+, Hulu, Max, Prime Video **and YouTube**, text chat only; Premium adds voice/video chat, more services and the iOS app. Never write "Teleparty has no calls" or "no YouTube".
- Scener: account required, extension; voice/video chat and no ads are Premium; phones can only chat.
- Metastream: web app plus extension, chat but no calls; closed source since August 2024 (the Electron app is long gone).
- Kosmi: browser, "no sign-up", voice/video, games, public rooms, optional Premium.

Listing texts for AlternativeTo, Product Hunt, Reddit and Turkish forums: `marketing/03-listings/listings.md`.

## Next candidates (write from 2027-01-21, keep alternating)

- TR: youtube-birlikte-izleme (pair of watch-youtube-together), ucretsiz-watch-party (pair of free-watch-party-app), teleparty-alternatifi, iphone-shareplay-alternatifi (Android'li arkadaşla), sesli-sohbetle-birlikte-muzik-dinleme (SoundCloud)
- EN: listen-to-music-together-online (SoundCloud), scener-alternative, shareplay-with-android-friends, kosmi-alternative, watch-party-for-classes (host lock), metastream-alternative
- Rule kept from phase 1: never imply Netflix/Disney+/Prime embedding or a native mobile app. Test a feature in a real browser before a post promotes it (Twitch was untested when its post was scheduled).

---

# Phase 1 (published Jul-Aug 2026)

Source: `marketing/01-research/keyword-research.md` — single source of truth, not re-derived here.

Scope: first 12 pages, chosen for signup-conversion odds over raw traffic.

Future writing agents: read this file only. Generate ONE article at a time, in Publishing Order. Update its Status row when done. Do not batch-generate.

## Why these 12

Three buckets, each tied directly to the research file's rankings:

- **Comparison / brand-defense pages (6)** — the research file's Highest Priority Keywords list is dominated by "[competitor] alternative" and "vs" searches (#1-6 on that list). These convert best because the searcher already wants to switch tools; they just need a reason to pick this one. The no-sign-up and free-tool pages sit in this bucket too because they're brand-defense in disguise — every major competitor gates something behind an account or a paywall, so "no sign up" and "free, no ads" are direct rebuttals to Watch2Gether, Rave, Scener, and Kast.
- **Developer / self-hosted pages (3)** — smaller audience, but the research file flags this cluster explicitly as high-value-per-visitor: self-hosters read READMEs, star repos, and link from their own blogs. None of the closed-source competitors can contest these keywords at all.
- **Pillar / use-case pages (3)** — the YouTube-sync and long-distance/video-chat clusters from the research file. These capture searchers who haven't picked a specific competitor to defect from yet, and they link back into the comparison and self-hosted pages once those are live.

## Comparison / Brand-Defense Pages

### 1. 2gether Watch: The Watch2Gether Alternative With No Sign-Up
- **Primary keyword:** watch2gether alternative
- **Secondary keywords:** watch2gether without account, free watch2gether alternative
- **Search intent:** Commercial
- **Funnel stage:** MOFU
- **Why it matters:** Ranked #1 in the research file's Highest Priority Keywords list; Watch2Gether is the category's best-known name, so defecting searches from it carry the most volume of any single competitor keyword.
- **Target audience:** Current or prospective Watch2Gether users frustrated by account walls or the paid tier.
- **Suggested URL:** `/blog/watch2gether-alternative`
- **Internal links to:** homepage (Create a Room CTA), Watch Party With No Sign-Up (#5), Best Watch Party Apps pillar (#4, once live)
- **Priority:** ★★★★★
- **Estimated difficulty:** Medium

### 2. Teleparty Alternative With Video Chat and Screen Share
- **Primary keyword:** teleparty alternative
- **Secondary keywords:** netflix party alternative, teleparty alternative with video chat
- **Search intent:** Commercial
- **Funnel stage:** MOFU
- **Why it matters:** Ranked #2 in Highest Priority Keywords. Teleparty (formerly Netflix Party) has no calls or screen share at all, which is 2gether Watch's clearest built-in-features win — worth naming directly rather than splitting into a separate "Netflix Party alternative" page and risking thin, duplicate content.
- **Target audience:** Teleparty users who want calls/screen share, or who want to watch YouTube/direct video URLs instead of being locked to supported streaming platforms.
- **Suggested URL:** `/blog/teleparty-alternative`
- **Internal links to:** homepage, Watch Party With Video Chat (#12), Watch2Gether Alternative (#1)
- **Priority:** ★★★★★
- **Estimated difficulty:** Medium

### 3. Watch2Gether vs Teleparty: Which Should You Use in 2026?
- **Primary keyword:** watch2gether vs teleparty
- **Secondary keywords:** teleparty vs watch2gether, best watch party app 2026
- **Search intent:** Commercial
- **Funnel stage:** MOFU
- **Why it matters:** Research file ranks this #6, with an explicit note that "X vs Y" searchers are further along and easier to convert than generic category searches. Positions 2gether Watch as the answer to "neither, actually" once both individual alternative pages exist to link into.
- **Target audience:** Undecided searchers comparing the two biggest names before picking a tool.
- **Suggested URL:** `/blog/watch2gether-vs-teleparty`
- **Internal links to:** Watch2Gether Alternative (#1), Teleparty Alternative (#2), homepage
- **Priority:** ★★★★★
- **Estimated difficulty:** Low

### 4. Best Watch Party Apps in 2026 (Compared)
- **Primary keyword:** best watch party app 2026
- **Secondary keywords:** best free watch party app, watch party app
- **Search intent:** Commercial
- **Funnel stage:** MOFU
- **Why it matters:** The research file's designated pillar for the Alternatives & Comparisons cluster (#4-5 in Highest Priority Keywords) and the highest-volume core-category term. Needs the individual alternative pages live first so the comparison table has somewhere to link.
- **Target audience:** Broad top-of-funnel searchers who haven't settled on a specific competitor to compare against yet.
- **Suggested URL:** `/blog/best-watch-party-apps`
- **Internal links to:** Watch2Gether Alternative (#1), Teleparty Alternative (#2), Watch2Gether vs Teleparty (#3), homepage
- **Priority:** ★★★★★
- **Estimated difficulty:** Medium

### 5. Watch Party Apps With No Sign-Up (2gether Watch and What Actually Requires an Account)
- **Primary keyword:** watch party no sign up
- **Secondary keywords:** watch party without account, anonymous watch party app, private watch party app
- **Search intent:** Commercial
- **Funnel stage:** MOFU-BOFU
- **Why it matters:** Research file's Quick Wins section calls this out by name: low difficulty, high business value, and no competitor can honestly claim it since Watch2Gether, Rave, Scener, and Kast all gate something behind an account.
- **Target audience:** Privacy-conscious users and anyone who has bounced off a competitor's signup wall.
- **Suggested URL:** `/blog/watch-party-no-sign-up`
- **Internal links to:** homepage, Free Watch Party App (#6), Watch2Gether Alternative (#1)
- **Priority:** ★★★★★
- **Estimated difficulty:** Low

### 6. Free Watch Party App With No Ads and No Premium Tier
- **Primary keyword:** free watch party app
- **Secondary keywords:** watch party app free no ads
- **Search intent:** Commercial
- **Funnel stage:** BOFU
- **Why it matters:** Research file ranks "free watch party app" #9 and "watch party app free no ads" as a low-difficulty quick win; directly rebuts the freemium paywalls on Watch2Gether and Rave.
- **Target audience:** Users who hit a paywall on a competitor's "free" tier.
- **Suggested URL:** `/blog/free-watch-party-app`
- **Internal links to:** Watch Party With No Sign-Up (#5), homepage
- **Priority:** ★★★★
- **Estimated difficulty:** Medium

## Developer / Self-Hosted Pages

### 7. Self-Hosted Watch Party: Run Your Own With Docker
- **Primary keyword:** self hosted watch party
- **Secondary keywords:** docker watch party app
- **Search intent:** Informational/Commercial
- **Funnel stage:** MOFU
- **Why it matters:** Research file's Quick Wins section: low competition, and the audience reads READMEs and links from their own blogs — exactly the kind of backlink-generating traffic a small product needs.
- **Target audience:** Developers and self-hosting enthusiasts who want to run their own instance rather than trust a third-party server.
- **Suggested URL:** `/blog/self-hosted-watch-party`
- **Internal links to:** GitHub repo / `docs/SELF-HOSTING.md`, Open Source Watch Party App (#8)
- **Priority:** ★★★★
- **Estimated difficulty:** Low

### 8. 2gether Watch Is Open Source: Why That Matters for a Watch Party App
- **Primary keyword:** open source watch party app
- **Secondary keywords:** (none — narrow, high-intent term)
- **Search intent:** Informational/Commercial
- **Funnel stage:** MOFU
- **Why it matters:** Research file flags near-zero competition here since every named competitor is closed-source; pairs with the self-hosted page to cover the full developer-segment cluster called out in the research file.
- **Target audience:** Developers evaluating whether to trust or contribute to the project.
- **Suggested URL:** `/blog/open-source-watch-party-app`
- **Internal links to:** Self-Hosted Watch Party (#7), GitHub repo
- **Priority:** ★★★
- **Estimated difficulty:** Low

### 9. Looking for a Watch2Gether Self-Hosted Alternative?
- **Primary keyword:** watch2gether self hosted alternative
- **Secondary keywords:** (none — narrow, high-intent term)
- **Search intent:** Commercial
- **Funnel stage:** MOFU
- **Why it matters:** Research file calls this a "two-birds keyword" — it catches both "alternative" searchers and "self hosted" searchers at once, and needs pages #1, #7, and #8 live first so it has somewhere real to point.
- **Target audience:** Watch2Gether users who specifically want to self-host rather than just switch to another SaaS.
- **Suggested URL:** `/blog/watch2gether-self-hosted-alternative`
- **Internal links to:** Watch2Gether Alternative (#1), Self-Hosted Watch Party (#7), Open Source Watch Party App (#8)
- **Priority:** ★★★★
- **Estimated difficulty:** Low

## Pillar / Use-Case Pages

### 10. How to Watch YouTube Together in Perfect Sync
- **Primary keyword:** watch youtube together
- **Secondary keywords:** sync youtube video with friends, youtube watch party without extension
- **Search intent:** Commercial
- **Funnel stage:** MOFU
- **Why it matters:** Research file ranks this cluster #11-13 in Highest Priority Keywords and calls it a quick win — most competitors bury their YouTube support under vague messaging, so a page that plainly says "paste a link, click load" wins on clarity alone.
- **Target audience:** Groups specifically wanting to watch YouTube (not a DRM streaming platform) together.
- **Suggested URL:** `/blog/watch-youtube-together`
- **Internal links to:** homepage, Watch Party With Video Chat (#12)
- **Priority:** ★★★★
- **Estimated difficulty:** Medium

### 11. Watching Movies Together in a Long-Distance Relationship
- **Primary keyword:** watch movies together long distance relationship
- **Secondary keywords:** long distance movie night app
- **Search intent:** Commercial
- **Funnel stage:** MOFU
- **Why it matters:** Research file ranks this #15-16; high business value because the built-in video call plus synced video is exactly what this use case needs, and it's an underserved persona angle none of the competitor pages target directly.
- **Target audience:** Couples or close friends in a long-distance relationship wanting a shared movie-night routine.
- **Suggested URL:** `/blog/watch-movies-together-long-distance`
- **Internal links to:** Watch Party With Video Chat (#12), homepage
- **Priority:** ★★★★
- **Estimated difficulty:** Medium

### 12. Watch Party Apps With Video Chat Built In
- **Primary keyword:** watch party with video chat
- **Secondary keywords:** video call while watching movie, watch party with webcam
- **Search intent:** Commercial
- **Funnel stage:** MOFU
- **Why it matters:** Research file ranks this #14 and it's the direct feature contrast with Teleparty (no calls at all); closes the loop between the YouTube-sync and long-distance use-case pages.
- **Target audience:** Groups who specifically want calls alongside synced video, not just chat.
- **Suggested URL:** `/blog/watch-party-with-video-chat`
- **Internal links to:** Teleparty Alternative (#2), Watch YouTube Together (#10), Watch Movies Together Long Distance (#11)
- **Priority:** ★★★★
- **Estimated difficulty:** Medium

## Publishing Order & Rationale

1. **Watch2Gether Alternative (#1)** — highest single keyword in the research file, no dependencies, stands alone.
2. **Teleparty Alternative (#2)** — second-highest keyword, no dependencies, stands alone.
3. **Watch2Gether vs Teleparty (#3)** — needs #1 and #2 live so the comparison has two real pages to link into instead of dead links.
4. **Best Watch Party Apps pillar (#4)** — needs #1, #2, #3 live so the comparison table can link to substantive pages, not stubs.
5. **Watch Party With No Sign-Up (#5)** — standalone quick win, but placed after the alternative pages so it can link back to #1 as a concrete example.
6. **Free Watch Party App (#6)** — standalone, links back to #5.
7. **Self-Hosted Watch Party (#7)** — standalone developer-segment page, no dependency on the comparison cluster.
8. **Open Source Watch Party App (#8)** — pairs with #7, published right after so they can cross-link immediately.
9. **Watch2Gether Self-Hosted Alternative (#9)** — the "two-birds" page; needs #1, #7, and #8 live first since it links to all three.
10. **Watch YouTube Together (#10)** — standalone use-case page, opens the pillar/use-case bucket.
11. **Watch Movies Together Long Distance (#11)** — standalone, links forward to #12.
12. **Watch Party With Video Chat (#12)** — published last so it can link back to #2, #10, and #11, tying the whole batch together.

## Status Table

| # | Title | Keyword | Type | Priority | Status |
|---|---|---|---|---|---|
| 1 | 2gether Watch: The Watch2Gether Alternative With No Sign-Up | watch2gether alternative | Comparison | ★★★★★ | Published |
| 2 | Teleparty Alternative With Video Chat and Screen Share | teleparty alternative | Comparison | ★★★★★ | Published |
| 3 | Watch2Gether vs Teleparty: Which Should You Use in 2026? | watch2gether vs teleparty | Comparison | ★★★★★ | Published |
| 4 | Best Watch Party Apps in 2026 (Compared) | best watch party app 2026 | Pillar | ★★★★★ | Published |
| 5 | Watch Party Apps With No Sign-Up | watch party no sign up | Comparison | ★★★★★ | Published |
| 6 | Free Watch Party App With No Ads and No Premium Tier | free watch party app | Comparison | ★★★★ | Published |
| 7 | Self-Hosted Watch Party: Run Your Own With Docker | self hosted watch party | Developer | ★★★★ | Published |
| 8 | 2gether Watch Is Open Source: Why That Matters | open source watch party app | Developer | ★★★ | Published |
| 9 | Looking for a Watch2Gether Self-Hosted Alternative? | watch2gether self hosted alternative | Developer | ★★★★ | Published |
| 10 | How to Watch YouTube Together in Perfect Sync | watch youtube together | Use-case | ★★★★ | Published |
| 11 | Watching Movies Together in a Long-Distance Relationship | watch movies together long distance relationship | Use-case | ★★★★ | Published |
| 12 | Watch Party Apps With Video Chat Built In | watch party with video chat | Use-case | ★★★★ | Published |

## Notes for Future Writing Agents

- Read this file only. Generate one article at a time, in the order above.
- After publishing, update the Status column for that row (and only that row).
- Do not invent new pages or reorder this batch — flag better opportunities back rather than substituting silently.
- Anything referencing a not-yet-shipped feature stays out of scope until it ships. In particular: 2gether Watch has no native mobile app and cannot embed DRM-locked platforms (Netflix, Disney+, Hulu, Max, Prime Video) — never imply otherwise, per the research file's low-priority flags on those keyword categories.
