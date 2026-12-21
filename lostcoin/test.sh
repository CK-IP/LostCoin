#!/bin/sh
# Full check used by /track: clean install, production build, type check, tests.
set -e
cd "$(dirname "$0")"
npm ci --no-audit --no-fund --loglevel=error
npm run build
npm test
