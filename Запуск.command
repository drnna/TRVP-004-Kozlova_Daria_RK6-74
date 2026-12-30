#!/bin/bash
set -eu
cd "$(dirname "$0")"
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
if [ -f local-db.sh ]; then bash local-db.sh; fi
if [ ! -d node_modules ]; then npm ci; fi
url=http://127.0.0.1:3218
if curl -sf "$url/api" | grep -q '"halls"'; then
 open "$url"
 exit
fi
(sleep 2; open "$url") &
exec node server.js
