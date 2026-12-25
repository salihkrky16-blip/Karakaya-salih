#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null; then
  echo "Node.js kurulu değil. https://nodejs.org adresinden LTS sürümünü kurun."
  exit 1
fi
exec node --disable-warning=ExperimentalWarning server.js
