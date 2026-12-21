#!/bin/sh
set -eu

if [ -f /run/live-transfer.sqlite ] && [ ! -e "$DATA_DIR/live.sqlite" ]; then
  mkdir -p "$DATA_DIR"
  chmod 700 "$DATA_DIR"
  cp /run/live-transfer.sqlite "$DATA_DIR/live.sqlite"
  chmod 600 "$DATA_DIR/live.sqlite"
fi

exec node server.js
