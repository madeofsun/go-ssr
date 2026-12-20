#!/bin/sh
set -eu

# Older Apple Silicon Go linkers can produce a missing LC_UUID or an
# invalid signature on recent macOS versions. Keep this local to our scripts.
case "$(go version)" in
  "go version go1.21."*" darwin/arm64")
    if [ -z "${GOFLAGS:-}" ]; then
      export GOFLAGS='"-ldflags=-linkmode=external -buildid="'
    fi
    ;;
esac
exec go "$@"
