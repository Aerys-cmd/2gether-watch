# Self-Hosting 2gether Watch

This guide covers two ways to run your own instance of 2gether Watch.

---

## Option A — Docker Compose (recommended)

The easiest way to self-host. The published image is
`ghcr.io/aerys-cmd/2gether-watch:latest`.

### Prerequisites

- A Linux server with [Docker](https://docs.docker.com/engine/install/) and the
  [Compose plugin](https://docs.docker.com/compose/install/)
- A domain name pointed at your server (required for HTTPS, which WebRTC
  camera/mic access needs in production browsers)
- Ports **80** and **443** open in your firewall

### 1. Set up Traefik (reverse proxy + TLS)

If you do not already have Traefik running, here is a minimal bootstrap:

```bash
# Create the shared network
docker network create web

# Create a Traefik data directory
mkdir -p /opt/traefik && cd /opt/traefik

cat > docker-compose.yml <<'EOF'
services:
  traefik:
    image: traefik:v3
    restart: unless-stopped
    command:
      - "--providers.docker=true"
      - "--providers.docker.exposedbydefault=false"
      - "--entrypoints.web.address=:80"
      - "--entrypoints.web.http.redirections.entrypoint.to=websecure"
      - "--entrypoints.websecure.address=:443"
      - "--certificatesresolvers.letsencrypt.acme.tlschallenge=true"
      - "--certificatesresolvers.letsencrypt.acme.email=you@example.com"
      - "--certificatesresolvers.letsencrypt.acme.storage=/acme.json"
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - "/var/run/docker.sock:/var/run/docker.sock:ro"
      - "./acme.json:/acme.json"
    networks:
      - web

networks:
  web:
    external: true
EOF

touch acme.json && chmod 600 acme.json
docker compose up -d
```

### 2. Deploy 2gether Watch

```bash
mkdir -p /opt/2gether-watch && cd /opt/2gether-watch

curl -fsSL https://raw.githubusercontent.com/Aerys-cmd/2gether-watch/main/docker-compose.yml \
  -o docker-compose.yml
```

Edit `docker-compose.yml` and put in **your own domain**: the Traefik rule below,
and `SITE_PUBLIC_URL=https://your.domain.com` in a `.env` file next to it:

```yaml
- "traefik.http.routers.2gether-watch.rule=Host(`your.domain.com`)"
```

Then start the service:

```bash
docker compose up -d
docker compose logs -f   # watch for startup errors
```

The app will be live at `https://your.domain.com` within a few seconds once
Let's Encrypt issues a certificate.

### Updating

```bash
docker compose pull
docker compose up -d
```

---

## Option B — Build from source

### Prerequisites

- [.NET 10 SDK](https://dotnet.microsoft.com/download/dotnet/10)
- A reverse proxy (nginx, Caddy, Traefik…) in front for HTTPS

### Steps

```bash
git clone https://github.com/Aerys-cmd/2gether-watch.git
cd 2gether-watch

dotnet publish 2gether-watch/2gether-watch.csproj \
  -c Release \
  -o ./publish \
  /p:UseAppHost=false

dotnet ./publish/2gether-watch.dll
```

The app listens on `http://localhost:5000` by default. Set the `ASPNETCORE_URLS`
environment variable to change the address:

```bash
ASPNETCORE_URLS=http://+:8080 dotnet ./publish/2gether-watch.dll
```

### Behind a reverse proxy

Set the following environment variables so ASP.NET Core honours forwarded headers
(required for HTTPS detection and WebSocket upgrades):

```bash
ASPNETCORE_FORWARDEDHEADERS_ENABLED=true
```

Refer to the
[ASP.NET Core reverse proxy documentation](https://learn.microsoft.com/aspnet/core/host-and-deploy/proxy-load-balancer)
for nginx/Caddy configuration examples.

---

## Configuration reference

| Environment variable | Default | Description |
|---|---|---|
| `ASPNETCORE_URLS` | `http://+:8080` | Listening address inside the container |
| `ASPNETCORE_FORWARDEDHEADERS_ENABLED` | `true` (compose) | Trust `X-Forwarded-*` headers from a reverse proxy |
| `ASPNETCORE_ENVIRONMENT` | `Production` | Set to `Development` for verbose logs |

---

## Error reporting with GlitchTip or Sentry (optional)

Set `SENTRY_DSN` (compose) or `Sentry__Dsn` to a GlitchTip/Sentry project DSN. Server
errors are sent by the .NET SDK. Browser errors from the room are posted to
`/api/errors` on your own server, which forwards them with the real DSN, so the DSN
never appears in the page. Leave it unset to send nothing.

## Adding a TURN server (optional)

By default the app uses only public Google STUN servers. Users behind strict NAT
or corporate firewalls may fail to establish peer-to-peer connections without a
TURN relay.

The room fetches its ICE servers from `/api/ice-servers`. The server makes
short-lived credentials there; the secrets never reach the browser. With neither
option below configured, it returns STUN only.

### Your own server (coturn)

Any small Debian or Ubuntu server with a public IPv4 address will do; the relay
uses little CPU, but every relayed stream counts twice against its traffic quota
(in and out).

1. Point a DNS name such as `turn.your.domain.com` at the server with an A record.
   On Cloudflare set it to **DNS only** (grey cloud): the proxy doesn't carry TURN.
2. On that server:

   ```bash
   curl -fsSLO https://raw.githubusercontent.com/Aerys-cmd/2gether-watch/main/deploy/turn/setup.sh
   sudo bash setup.sh turn.your.domain.com
   ```

3. If the hosting provider has its own firewall, open UDP 3478, TCP 3478, TCP 443
   and UDP 49152-53247.
4. The script prints `TURN_URLS` and `TURN_SECRET`. Put both in the app's `.env`,
   make sure its `docker-compose.yml` passes them on as `Turn__Urls` and
   `Turn__Secret`, and run `docker compose up -d`.

There is no `turns:` (TLS) address on purpose: the media is already encrypted end
to end, and Chromium-based clients have been known to reject Let's Encrypt
certificates for TURN. Plain TURN on TCP 443 covers networks that filter by port.

### Cloudflare

Set `CloudflareTurn__KeyId` and `CloudflareTurn__ApiToken` (or
`CLOUDFLARE_TURN_KEY_ID` / `CLOUDFLARE_TURN_API_TOKEN`). Used only when your own
server isn't configured.

---

## Running tests

```bash
dotnet test 2gether-watch.Tests/2gether-watch.Tests.csproj
```
