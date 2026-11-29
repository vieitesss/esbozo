#!/bin/sh
# The run inside the image `docker/e2e.Dockerfile` builds: the worktree, mounted
# read-only at `/src`, copied over the dependencies the image installed from the
# lockfile.
#
# `exec` hands the suite the container's process, so a terminal's Ctrl-C reaches
# it and not a wrapper's corpse: e2e cleans up and reports finish.
set -eu

# The entries under the mount, not the mount itself: Docker Desktop reports the
# mount root's own metadata as changed between the listing and the read, and tar
# then calls an honest copy a failure (`tar: .: file changed as we read it`, on
# every run). Archiving what sits under it is the same copy minus that entry.
# The subshell keeps `/work` the working directory: pnpm run from the read-only
# mount tries to install its dependencies there.
( cd /src && find . -mindepth 1 -maxdepth 1 -print0 |
  tar --exclude=./node_modules \
    --exclude=./.git \
    --exclude=./dist \
    --exclude=./.e2e \
    --null --files-from=- -cf /tmp/source.tar )
tar -C /work -xf /tmp/source.tar
rm /tmp/source.tar

if [ "$#" -eq 0 ]; then
  exec pnpm e2e
fi
pnpm build
exec pnpm exec e2e run "$@"
