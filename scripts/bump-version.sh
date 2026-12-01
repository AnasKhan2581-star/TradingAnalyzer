#!/bin/sh
# Writes a new version stamp so browsers fetch fresh CSS/JS after a deploy.
cd "$(dirname "$0")/.." && printf '{ "v": "%s" }\n' "$(date -u +%Y%m%d%H%M%S)" > version.json && cat version.json
