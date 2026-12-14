#!/bin/sh
set -eu
if [ "$1" = relay ]; then
  /app/comment-policy -check
fi
exec /app/strfry "$@"
