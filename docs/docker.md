# Docker

An image that runs `ez serve` on a mounted folder, so esbozo sits next to the other services on a machine. It is published as `ghcr.io/vieitesss/esbozo`; `Dockerfile` builds it, and `.dockerignore` cuts the build context down.

## Pull

```sh
docker pull ghcr.io/vieitesss/esbozo
```

| where it came from | tags |
| --- | --- |
| a Release, a `vX.Y.Z` tag push | `X.Y.Z`, `X.Y`, `X`, `latest` |
| a push to `main`, once `check` went green | `main`, `sha-<short>` |

A pull request builds the image and pushes nothing.

The image sets `ESBOZO_DOCKER=1`, so `ez update` refuses to replace the binary it is running and prints the `docker pull` line instead.

## Where the folder is reachable

`ez serve` binds `127.0.0.1` by default, and a loopback inside a container is reachable from nowhere. The image therefore passes `--host 0.0.0.0`, which moves the decision to the network the container sits on:

- `-p 127.0.0.1:4320:4320` limits ingress from the host's network: no other machine there gets in, which is the reach `ez serve` has on its own.
- `-p 4320:4320` publishes every interface, so the host's network gets in too.

Neither flag limits the Docker network. The container is on it, and every other container on the same network reaches `0.0.0.0:4320` whatever the publish side says, because that traffic never leaves the network. There is no authentication on any of these paths, and the folder is writable by whoever arrives. So keep untrusted peers off that network, or, when they must reach the server, add `--read-only`:

```sh
docker network create esbozo
docker run --rm --network esbozo -p 127.0.0.1:4320:4320 -v "$PWD/diagrams:/scenes" esbozo
docker run --rm --network esbozo --read-only -p 127.0.0.1:4320:4320 -v "$PWD/diagrams:/scenes" esbozo
```

[docs/save-api.md](save-api.md) is the reference for the HTTP routes and what a save guarantees.

## Writes and the user

`/scenes` is a mount, and it has to be a directory that already exists and is writable by the user the server runs as. The image runs as `nonroot`, uid 65532. A bind mount keeps the host folder's ownership instead of copying the image's, so the two agree only where Docker Desktop maps them (macOS, Windows); on a native Linux host they differ, and the container user cannot even read a folder of mode `0700`. Run it as the folder's owner there:

```sh
docker run --rm -p 127.0.0.1:4320:4320 --user "$(id -u):$(id -g)" -v "$PWD/diagrams:/scenes" esbozo
```

Mount a folder that is already there. `-v` on a path that does not exist creates it, owned by root and mode `0755`, so the container user cannot write it and neither can the host user. A write that does fail answers `500` with `EACCES` and the server keeps serving; a folder it cannot read stops it at startup.

A named volume starts out right instead, because `/scenes` in the image belongs to uid 65532 and Docker copies the mount point's owner from the image:

```sh
docker volume create esbozo-scenes
docker run --rm -p 127.0.0.1:4320:4320 -v esbozo-scenes:/scenes esbozo
```
