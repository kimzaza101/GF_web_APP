#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
: "${DUCKDNS_DOMAIN:?Set DUCKDNS_DOMAIN via EnvironmentFile}"
: "${DUCKDNS_TOKEN:?Set DUCKDNS_TOKEN via EnvironmentFile}"
[[ $DUCKDNS_DOMAIN =~ ^[a-zA-Z0-9-]+$ ]] || { echo 'Invalid DuckDNS subdomain' >&2; exit 1; }
[[ $DUCKDNS_TOKEN =~ ^[a-zA-Z0-9-]+$ ]] || { echo 'Invalid DuckDNS token' >&2; exit 1; }
# Config on stdin keeps the token out of curl's process arguments and journal.
response=$(curl --config - <<EOF
silent
show-error
fail
connect-timeout = 15
max-time = 45
url = "https://www.duckdns.org/update?domains=${DUCKDNS_DOMAIN}&token=${DUCKDNS_TOKEN}&ip="
EOF
)
[[ $response == OK ]] || { echo 'DuckDNS update failed' >&2; exit 1; }
echo 'DuckDNS updated'
