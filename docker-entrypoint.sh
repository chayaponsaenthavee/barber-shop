#!/bin/sh
set -e

# Docker volumes (a Render disk, a Fly volume, a Compose volume) are mounted
# as root, while the app must not run as root. Fix the SQLite directory and
# drop to the image's `node` user before starting the process.
if [ "$(id -u)" = "0" ]; then
  mkdir -p /app/data
  chown -R node:node /app/data
  exec gosu node "$@"
fi

exec "$@"
