#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")/.."
if [ -x ./phaedra ]; then exec ./phaedra serve; fi
exec bun run start
