#!/usr/bin/env bash
# Dedicated Oracle VM: preserve OUTPUT rules and place ingress before image REJECTs.
set -Eeuo pipefail
[[ $EUID == 0 ]] || { echo 'Run firewall as root' >&2; exit 1; }
for tool in iptables ip6tables; do
  "$tool" -w -N SECRETARY_INPUT 2>/dev/null || true
  "$tool" -w -F SECRETARY_INPUT
  "$tool" -w -A SECRETARY_INPUT -i lo -j ACCEPT
  "$tool" -w -A SECRETARY_INPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
  # ICMP is required for discovery and path MTU, not an application port.
  if [[ $tool == ip6tables ]]; then
    "$tool" -w -A SECRETARY_INPUT -p ipv6-icmp -j ACCEPT
  else
    "$tool" -w -A SECRETARY_INPUT -p icmp -j ACCEPT
  fi
  "$tool" -w -A SECRETARY_INPUT -p tcp -m multiport --dports 22,80,443 -j ACCEPT
  "$tool" -w -A SECRETARY_INPUT -j DROP
  while "$tool" -w -C INPUT -j SECRETARY_INPUT 2>/dev/null; do "$tool" -w -D INPUT -j SECRETARY_INPUT; done
  "$tool" -w -I INPUT 1 -j SECRETARY_INPUT
done
