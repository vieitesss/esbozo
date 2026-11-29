#!/bin/sh
set -eu

version=$(node -p 'require("./package.json").version')

case "${GITHUB_EVENT_NAME:?}" in
  push)
    if [ "v$version" != "${GITHUB_REF_NAME:?}" ]; then
      printf 'release: %s is not package.json value v%s\n' "$GITHUB_REF_NAME" "$version" >&2
      exit 1
    fi
    tag="$GITHUB_REF_NAME"
    stamp=release
    ;;
  *)
    tag=main
    stamp=main
    ;;
esac

printf 'version=%s\ntag=%s\nstamp=%s\n' "$version" "$tag" "$stamp" >>"${GITHUB_OUTPUT:?}"
