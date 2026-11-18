#!/usr/bin/with-contenv bashio
# shellcheck shell=bash
set -e

export THUIS_MODE="$(bashio::config 'mode')"
export APP_PASSCODE="$(bashio::config 'passcode')"
export LOG_LEVEL="$(bashio::config 'log_level')"
export DATA_DIR=/data
export WEB_DIST=/app/web
# IPv4 and IPv6 together when the container has IPv6 (Home Assistant's Docker network
# forwards IPv6 connections, e.g. to homeassistant.local, to it); otherwise IPv4 only.
# Read the file: files in /proc always report size 0, so `[ -s … ]` would never be true.
if [ -n "$(cat /proc/net/if_inet6 2>/dev/null)" ]; then export HOST=::; else export HOST=0.0.0.0; fi
export PORT=8099
# Plain-HTTP listener for Home Assistant ingress (only reachable by the Supervisor proxy).
export INGRESS_PORT=8098

if bashio::config.has_value 'ha_url' && bashio::config.has_value 'ha_token'; then
  export HA_URL="$(bashio::config 'ha_url')"
  export HA_TOKEN="$(bashio::config 'ha_token')"
  bashio::log.info "Connecting to Home Assistant at ${HA_URL} with a long-lived token"
else
  bashio::log.info "Connecting to Home Assistant through the Supervisor"
fi

if bashio::config.has_value 'spotify_client_id' && bashio::config.has_value 'spotify_client_secret'; then
  export SPOTIFY_CLIENT_ID="$(bashio::config 'spotify_client_id')"
  export SPOTIFY_CLIENT_SECRET="$(bashio::config 'spotify_client_secret')"
  bashio::log.info "Searching Spotify with Thuis' own Spotify app"
fi

if bashio::config.true 'ssl'; then
  export TLS_CERT_FILE="/ssl/$(bashio::config 'certfile')"
  export TLS_KEY_FILE="/ssl/$(bashio::config 'keyfile')"
  if [ ! -f "${TLS_CERT_FILE}" ] || [ ! -f "${TLS_KEY_FILE}" ]; then
    bashio::exit.nok "Certificate or key not found in /ssl (${TLS_CERT_FILE}, ${TLS_KEY_FILE})"
  fi
  bashio::log.info "Serving HTTPS on port 8099"
fi

if bashio::config.true 'remote_access'; then
  # Tailscale in userspace mode: Thuis joins the tailnet as its own machine ("thuis"), so
  # devices in the tailnet reach Thuis and nothing else of Home Assistant. State (the
  # machine key) lives in /data, so it's part of the backups. The server signs in and
  # sets up `tailscale serve` to the loopback-only remote listener below.
  mkdir -p /data/tailscale /run/tailscale
  export TAILSCALE_SOCKET=/run/tailscale/tailscaled.sock
  export REMOTE_PORT=8097
  export REMOTE_HOSTNAME=thuis
  (
    while true; do
      tailscaled --tun=userspace-networking --statedir=/data/tailscale --socket="${TAILSCALE_SOCKET}" \
        --no-logs-no-support > /dev/null 2>&1 || true
      bashio::log.warning "Tailscale stopped; restarting in 5 seconds"
      sleep 5
    done
  ) &
  bashio::log.info "Remote access through Tailscale is on"
fi

if [ "${THUIS_MODE}" = "live" ] && [ "${#APP_PASSCODE}" -lt 6 ]; then
  bashio::exit.nok "Set a passcode of at least 6 characters in the app's configuration."
fi

bashio::log.info "Starting Thuis (${THUIS_MODE})"
cd /app
# node:sqlite is still marked experimental in Node 22; the warning would only clutter the log.
exec node --disable-warning=ExperimentalWarning /app/server.mjs
