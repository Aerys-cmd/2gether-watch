#!/usr/bin/env bash
# Turns a Debian/Ubuntu server into the TURN relay for 2gether Watch (coturn).
#
#   sudo bash setup.sh turn.example.com
#
# Safe to run again: it keeps the existing secret and rewrites the config.
# Set PUBLIC_IP=1.2.3.4 if the public address can't be detected.
set -euo pipefail

CONF=/etc/turnserver.conf
MIN_PORT=49152
MAX_PORT=53247

die() { echo "ERROR: $*" >&2; exit 1; }

HOST="${1:-}"
[[ "$HOST" =~ ^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || die "usage: sudo bash setup.sh turn.example.com"
[[ $EUID -eq 0 ]] || die "run as root (sudo)"
command -v apt-get >/dev/null || die "this script supports Debian and Ubuntu only"
command -v systemctl >/dev/null || die "systemd is required"

echo "==> Installing coturn"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q coturn curl openssl iproute2

LOCAL_IP="$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p')"
PUBLIC_IP="${PUBLIC_IP:-$(curl -4 -fsS --max-time 10 https://api.ipify.org || true)}"
[[ "$LOCAL_IP" =~ ^[0-9.]+$ ]] || die "could not find this server's IPv4 address"
[[ "$PUBLIC_IP" =~ ^[0-9.]+$ ]] || die "could not find the public IPv4 address; run again with PUBLIC_IP=... before 'bash'"

# Keep the secret across runs, so the app's settings stay valid.
SECRET="$(sed -n 's/^static-auth-secret=//p' "$CONF" 2>/dev/null | head -n1 || true)"
[[ -n "$SECRET" ]] || SECRET="$(openssl rand -hex 32)"

# Port 443 gets through networks that only allow web traffic. Skip it if something else has it.
systemctl stop coturn || true
USE_443=1
if [[ -n "$(ss -Hltn 'sport = :443')" ]]; then
  USE_443=0
  echo "WARNING: TCP port 443 is already in use on this server (an old web server or proxy?)."
  echo "         Continuing without it. Free the port and run this again to use it."
fi

echo "==> Writing $CONF"
if [[ -f "$CONF" && ! -f "$CONF.orig" ]]; then cp -p "$CONF" "$CONF.orig"; fi
umask 077
{
  cat <<CONF
# Written by 2gether Watch deploy/turn/setup.sh; running it again overwrites this file.
realm=$HOST
listening-port=3478
listening-ip=$LOCAL_IP
# IPv4 only: nothing here can be used to reach IPv6 addresses.
relay-ip=$LOCAL_IP
CONF
  if [[ "$LOCAL_IP" != "$PUBLIC_IP" ]]; then
    echo "external-ip=$PUBLIC_IP/$LOCAL_IP"
    # Two people who are both relayed meet on this address.
    echo "allowed-peer-ip=$LOCAL_IP"
  fi
  if [[ $USE_443 -eq 1 ]]; then echo "aux-server=$LOCAL_IP:443"; fi
  cat <<CONF
min-port=$MIN_PORT
max-port=$MAX_PORT

# The app signs short-lived credentials with this secret (Turn/IceServerProvider.cs).
use-auth-secret
static-auth-secret=$SECRET
fingerprint
stale-nonce=600

# Media is already encrypted end to end (DTLS-SRTP), so the relay needs no certificate.
no-tls
no-dtls
no-cli
no-tcp-relay
no-multicast-peers
syslog

# One person in a full room needs 9 connections, up to 3 relay addresses each, plus restarts.
user-quota=100
total-quota=1200
# Bytes per second for one relay address (12 Mbit/s).
max-bps=1500000

# Never relay into private or reserved networks.
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.0.0.0-192.0.0.255
denied-peer-ip=192.168.0.0-192.168.255.255
denied-peer-ip=198.18.0.0-198.19.255.255
denied-peer-ip=224.0.0.0-255.255.255.255
CONF
} > "$CONF"
chown root:turnserver "$CONF"
chmod 640 "$CONF"

# Older Debian packages need this switch.
if [[ -f /etc/default/coturn ]]; then
  sed -i 's/^#\?TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn
fi

mkdir -p /etc/systemd/system/coturn.service.d
cat > /etc/systemd/system/coturn.service.d/2gether-watch.conf <<'UNIT'
[Service]
# Lets the unprivileged turnserver user listen on port 443.
AmbientCapabilities=CAP_NET_BIND_SERVICE
LimitNOFILE=65536
Restart=always
RestartSec=5
UNIT
chmod 755 /etc/systemd/system/coturn.service.d
chmod 644 /etc/systemd/system/coturn.service.d/2gether-watch.conf

if command -v ufw >/dev/null && ufw status | grep -q '^Status: active'; then
  echo "==> Opening ports in ufw"
  ufw allow 3478/udp
  ufw allow 3478/tcp
  if [[ $USE_443 -eq 1 ]]; then ufw allow 443/tcp; fi
  ufw allow "$MIN_PORT:$MAX_PORT/udp"
fi

echo "==> Starting coturn"
systemctl daemon-reload
systemctl enable coturn
systemctl restart coturn
sleep 3
systemctl is-active --quiet coturn || die "coturn did not start; see: journalctl -u coturn -n 50"
[[ -n "$(ss -Hltn 'sport = :3478')" ]] || die "coturn is not listening on 3478; see: journalctl -u coturn -n 50"

URLS="turn:$HOST:3478?transport=udp,turn:$HOST:3478?transport=tcp"
if [[ $USE_443 -eq 1 ]]; then
  if [[ -n "$(ss -Hltn 'sport = :443')" ]]; then
    URLS="$URLS,turn:$HOST:443?transport=tcp"
  else
    echo "WARNING: coturn did not open port 443; continuing with 3478 only."
  fi
fi

DNS_IP="$(getent ahostsv4 "$HOST" | awk 'NR==1 {print $1}' || true)"
if [[ "$DNS_IP" != "$PUBLIC_IP" ]]; then
  echo "WARNING: $HOST resolves to '${DNS_IP:-nothing}', not $PUBLIC_IP."
  echo "         Add an A record for it (in Cloudflare: 'DNS only', grey cloud)."
fi

cat <<DONE

Done. If your hosting provider has its own firewall, open there:
  UDP 3478, TCP 3478, TCP 443, UDP $MIN_PORT-$MAX_PORT

Put these two lines in the .env file next to the app's docker-compose.yml.
TURN_SECRET is a password: don't post or commit it.

TURN_URLS=$URLS
TURN_SECRET=$SECRET
DONE
