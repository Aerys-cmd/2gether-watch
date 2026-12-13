# Listing texts, ready to paste

Written 2026-12-13. Recep posts these himself; nothing here has been posted.

Before posting anywhere:
- Read each site's self-promotion rules first. Most subreddits and Turkish forums remove "I made this" posts outside a specific thread or day.
- Say plainly that you built it. Undisclosed self-promotion gets removed and hurts the domain.
- Answer comments for the first few hours. That matters more than the post text.
- Use the links with UTM tags below so GA shows which listing brought people (`utm_source` / `utm_medium=listing`).
- Do not promise Netflix/Disney+/Prime playback, a mobile app, or rooms over 10 people.

Facts used below (keep in sync with the product): free, no account, no ads, no paid tier; browser only, phones included; YouTube, Vimeo, Twitch, SoundCloud, direct video files; shared queue; built-in mic/camera, chat, emoji reactions; screen share from a computer; host can lock the player and remove people; up to 10 people; peer-to-peer WebRTC (server only relays signaling); open source (MIT), Docker self-hosting; UI in EN, TR, ES, PT-BR, DE, FR.

---

## 1. AlternativeTo

Link: `https://2gether-watch.lunavex.com/?utm_source=alternativeto&utm_medium=listing`

Submit at alternativeto.net ("Add application"), then on the app page use "Suggest as alternative to" for: **Watch2Gether, Rave, Kast, Teleparty, Discord (Watch Together), Kosmi, Metastream, Syncplay**.

**Name:** 2gether Watch

**Short description (one line):**
Free, open-source watch party in the browser: synced YouTube, Vimeo and Twitch with built-in video chat. No account, no ads, no download.

**Description:**
2gether Watch lets a small group watch the same video at the same moment from one link. Start a room, send the link, and everyone who opens it sees the same frame; play, pause and seek apply to everyone.

- No account for anyone, no ads, no paid tier
- Works in any modern browser, on computers and phones (iPhone included)
- YouTube, Vimeo, Twitch, SoundCloud and direct video file links
- Shared queue that plays the next video for everyone
- Built-in mic and camera, text chat and emoji reactions
- Screen sharing from a computer, with tab audio
- Host controls: lock the player, give control to others, remove someone
- Up to 10 people per room
- Peer-to-peer calls (WebRTC): the server never sees audio or video
- Open source (MIT) and self-hostable with Docker
- Interface in English, Turkish, Spanish, Portuguese, German and French

**Platforms:** Online / Web-based, Self-Hosted
**License:** Free, Open Source (MIT)
**Tags / features:** watch-party, synchronized-playback, video-chat, screen-sharing, no-registration-required, ad-free, privacy-focused, self-hosted, webrtc, youtube
**Source code:** https://github.com/Aerys-cmd/2gether-watch

---

## 2. Product Hunt

Link: `https://2gether-watch.lunavex.com/?utm_source=producthunt&utm_medium=listing`

Launch on a Tuesday to Thursday, 00:01 Pacific time (11:01 Turkey time). Gallery: the hero screenshots in `wwwroot/img/home/` (keep the Big Buck Bunny credit) plus a 30-60 s screen recording of two people joining one room.

**Name:** 2gether Watch

**Tagline (max 60 chars):**
Watch together from one link: no account, no ads

**Description (max 260 chars):**
A free, open-source watch party that runs in the browser. Start a room, send the link, and everyone watches YouTube, Vimeo or Twitch in sync, with video chat in the same tab. No sign-up, no download, no ads, no paid tier. Up to 10 people.

**Topics:** Video, Social Network, Open Source, Privacy

**Maker's first comment:**
Hi Product Hunt! I built 2gether Watch because every watch party tool I tried wanted something first: an account, an extension, an app, or a subscription to hide the ads. Getting my family into one room took longer than the video.

So the rule here is: one link, and you're in.

- Paste a YouTube, Vimeo, Twitch or SoundCloud link (or a direct video file) and everyone stays in sync
- Turn on mic and camera in the same tab; calls are peer-to-peer, so the server never sees your video
- Line videos up in a shared queue
- Share your screen from a computer for anything else
- The host can lock the player so nobody skips ahead

What it doesn't do: Netflix and other copy-protected services can't be played inside any website, and rooms hold up to 10 people. It's built for friends, couples and small groups, not big public rooms.

It's open source (MIT), and you can self-host it with Docker. I'd love to hear what's missing for your movie nights.

---

## 3. Reddit

Rules change often; check each subreddit's sidebar before posting. Good fits:

| Subreddit | Angle | Note |
|---|---|---|
| r/SideProject | Built it, here's why | Self-promo allowed |
| r/selfhosted | Self-hostable, Docker, open source | Lead with the repo and SELF-HOSTING.md, not the hosted site |
| r/webdev | WebRTC mesh + sync engine | Only in "Showoff Saturday" |
| r/opensource | MIT, small codebase | |
| r/InternetIsBeautiful | Just the site | Strict: no "I made", no signup sites; title describes the site |
| r/LongDistance | Movie nights | Check rules; usually only in a weekly resources thread. Ask mods first |

### r/SideProject

**Title:** I built a watch party that needs nothing but a link: no account, no ads, video chat built in

**Body:**
My friends are split between iPhone and Android, half of them aren't on Discord, and Rave vanished from the App Store. Every movie night started with 15 minutes of "download this, make an account".

So I built 2gether Watch: https://2gether-watch.lunavex.com/?utm_source=reddit&utm_medium=listing&utm_campaign=sideproject

- Start a room, send the link, everyone watches the same frame
- YouTube, Vimeo, Twitch, SoundCloud and video file links, plus a shared queue
- Mic and camera in the same tab (peer-to-peer WebRTC, the server only does signaling)
- Screen share from a computer
- Host can lock the player
- No account, no ads, no paid tier; open source (MIT)

Limits, honestly: max 10 people per room, and Netflix-style DRM services can't play inside a website.

Stack: ASP.NET Core for signaling, Svelte 5 for the room, full-mesh WebRTC. Happy to answer questions, and I'd love feedback on what makes you drop off in the first minute.

### r/selfhosted

**Title:** 2gether Watch: open-source, self-hostable watch party with built-in video chat (Docker, MIT)

**Body:**
I've been working on an open-source watch party app and it now has a proper Docker setup: https://github.com/Aerys-cmd/2gether-watch

- Synced YouTube, Vimeo, Twitch, SoundCloud and direct video files
- Mic, camera and screen share over peer-to-peer WebRTC; the server is only a WebSocket signaling relay and never touches media
- No accounts or database: rooms live in memory
- Host controls (lock player, kick)
- Optional TURN via Cloudflare for people behind strict NATs; STUN only if you don't set it
- UI in 6 languages

Self-hosting guide: `docs/SELF-HOSTING.md` in the repo. There's also a hosted instance if you want to try it first: https://2gether-watch.lunavex.com/?utm_source=reddit&utm_medium=listing&utm_campaign=selfhosted

Limits: full mesh, so 10 people per room max. Feedback on the compose file and reverse-proxy setup is very welcome.

### r/InternetIsBeautiful

**Title:** A website where you and your friends can watch the same YouTube video in sync and video chat, from one link, without signing up

(Link post to `https://2gether-watch.lunavex.com/?utm_source=reddit&utm_medium=listing&utm_campaign=iib`. Don't comment as the maker unless asked.)

---

## 4. Türk forumları

Her forumun reklam/tanıtım kuralına önce bak: Technopat Sosyal ve DonanımHaber'de tanıtım genelde sadece ilgili bölümde ya da "kendi projem" konularında kabul ediliyor. Ekşi Sözlük'te reklam entry'si silinir; orada yazmamak en güvenlisi. Konu açtıktan sonra ilk saatlerde soruları cevapla.

Link: `https://2gether-watch.lunavex.com/tr?utm_source=<forum>&utm_medium=listing` (`<forum>` yerine technopat, donanimhaber, eksi, reddit-turkey gibi)

### Uzun sürüm (Technopat Sosyal, DonanımHaber "Yazılım / Kendi projeniz" bölümleri)

**Başlık:** Üyeliksiz, reklamsız birlikte video izleme sitesi yaptım: tek link, görüntülü konuşma içinde

**Metin:**
Merhaba, arkadaşlarla uzaktan film/video izlemek için bir site yaptım, fikrinizi merak ediyorum.

Neden yaptım: Rave iPhone'dan kalktı, Discord'un Watch Together'ı 180 dakikada kesiyor ve herkesin Discord'da olmasını istiyor, Watch2Gether'da reklam var. Bizim grupta her film gecesi "şunu indir, hesap aç" ile başlıyordu.

2gether Watch nasıl çalışıyor:
- **Oda aç**'a basıyorsun, linki WhatsApp'tan atıyorsun, linke tıklayan herkes aynı saniyeyi izliyor
- YouTube, Vimeo, Twitch, SoundCloud ve doğrudan video dosyası linkleri
- Sıraya ekleme: biri bitince sıradaki herkeste başlıyor
- Mikrofon ve kamera aynı sekmede (eşler arası WebRTC, sunucu görüntünü görmüyor)
- Bilgisayardan ekran paylaşımı
- Oda sahibi oynatıcıyı kilitleyebiliyor
- Hesap yok, reklam yok, ücretli paket yok; arayüz Türkçe
- Telefonda tarayıcıdan çalışıyor (iPhone dahil), uygulama yok
- Açık kaynak (MIT), isteyen Docker ile kendi sunucusunda kurabiliyor

Dürüst sınırlar: odaya en fazla 10 kişi giriyor; Netflix, Disney+, Prime gibi kopya korumalı platformlar hiçbir sitenin içinde oynatılamıyor.

Link: https://2gether-watch.lunavex.com/tr?utm_source=technopat&utm_medium=listing

Hata bulursanız ya da eksik gördüğünüz bir şey olursa yazın, düzeltirim.

### Kısa sürüm (r/Turkey, Discord sunucuları, WhatsApp grupları)

Arkadaşlarla uzaktan aynı anda video izlemek için üyeliksiz, reklamsız bir site yaptım. Linki atıyorsun, herkes aynı saniyeyi izliyor, kamera ve mikrofon da aynı sekmede. YouTube, Twitch, Vimeo çalışıyor, telefonda da açılıyor. Deneyip ne eksik söylerseniz sevinirim: https://2gether-watch.lunavex.com/tr?utm_source=reddit-turkey&utm_medium=listing

### Ekşi Sözlük notu

"rave alternatifi", "watch2gether" gibi başlıklara link bırakmak kurala aykırı ve silinir. Kullanıcı gibi davranıp kendi siteni övmek de (ya da başkasına yazdırmak) hem kurala hem güvene zarar verir. Yazacaksan yapımcı olduğunu açıkça söyle.
