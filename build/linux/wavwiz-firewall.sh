#!/usr/bin/env bash
# 0.8.0: open the WavWiz ports in the Linux firewall, for the home network only (like the Windows installer's Private / local-subnet rules).
#   sudo ./wavwiz-firewall.sh [--apply] [--airplay-out] [--remove]
# Without --apply it only PRINTS the commands. Uses ufw when it is active, else firewalld when it is running; with neither it prints what to open.
# Ports (server.json defaults): TCP 47800 web, 47443 web (HTTPS), 47801 audio; UDP 47802 clock, 47803 discovery, 5353 mDNS.
# --airplay-out also opens UDP 319/320 (PTP timing for AirPlay 2 speakers). The WavWiz Player needs no open ports (it connects out to the server);
# if "wavwiz-player find" finds nothing behind a strict firewall, pair with --server <address> instead.
# The AirPlay / Spotify receivers pick their own ports at run time: with a strict firewall allow the home network to this machine (shown below).
set -euo pipefail
APPLY=0; PTP=1; REMOVE=0   # AirPlay 2 is on by default, so UDP 319/320 are opened by default (--airplay-out kept for old command lines)
for a in "$@"; do case "$a" in --apply) APPLY=1;; --airplay-out) PTP=1;; --remove) REMOVE=1;; -h|--help) sed -n '2,9p' "$0"; exit 0;; *) echo "unknown option $a" >&2; exit 2;; esac; done
TCP="${WAVWIZ_FW_TCP:-47800 47443 47801 47811}"; UDP="${WAVWIZ_FW_UDP:-47802 47803 5353}"; [ "$PTP" = 1 ] && UDP="$UDP 319 320"
# the home network = the subnet of the default route's interface (e.g. 192.168.1.0/24)
dev="$(ip -o route show default 2>/dev/null | awk '{for(i=1;i<NF;i++) if ($i=="dev") {print $(i+1); exit}}')"
net="$(ip -o -f inet route show dev "${dev:-lo}" scope link 2>/dev/null | awk '{print $1; exit}')"
[ -n "$net" ] || { echo "Could not find the home network subnet; set WAVWIZ_FW_NET=192.168.1.0/24 and run again." >&2; net="${WAVWIZ_FW_NET:-}"; [ -n "$net" ] || exit 1; }
net="${WAVWIZ_FW_NET:-$net}"
run() { if [ "$APPLY" = 1 ]; then echo "+ $*"; "$@"; else echo "$*"; fi; }

if command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q "Status: active"; then
  verb=allow; cmt="comment WavWiz"; [ "$REMOVE" = 1 ] && { verb="delete allow"; cmt=""; }   # ufw delete matches the rule without its comment
  for p in $TCP; do run ufw $verb from "$net" to any port "$p" proto tcp $cmt; done
  for p in $UDP; do run ufw $verb from "$net" to any port "$p" proto udp $cmt; done
elif command -v firewall-cmd >/dev/null && firewall-cmd --state >/dev/null 2>&1; then
  zone="$(firewall-cmd --get-default-zone)"; op=add; [ "$REMOVE" = 1 ] && op=remove
  for p in $TCP; do run firewall-cmd --permanent --zone="$zone" --$op-rich-rule="rule family=ipv4 source address=$net port port=$p protocol=tcp accept"; done
  for p in $UDP; do run firewall-cmd --permanent --zone="$zone" --$op-rich-rule="rule family=ipv4 source address=$net port port=$p protocol=udp accept"; done
  run firewall-cmd --reload
else
  echo "No active ufw or firewalld found: nothing to do (an inactive firewall lets WavWiz through)."
  echo "If you use another firewall, allow from $net: TCP $TCP and UDP $UDP."
  exit 0
fi
[ "$APPLY" = 1 ] || echo "(printed only; run again with --apply to make these changes)"
echo "AirPlay / Spotify receivers on a strict firewall: allow all traffic from $net to this machine (e.g. ufw allow from $net)."
