# Changelog

Each version's section becomes its GitHub Release notes. Settings → Updates
shows every section between the version you're running and the latest.

## [1.1.0] - 2026-12-11

- New: one-click updates. Settings → Updates checks github.com/hazarduz/gamevault
  for new releases and, with the Docker socket mounted (see docker-compose.yml),
  installs one for you — pulls the new image and recreates the container, keeping
  your settings and volumes. Without the socket mounted, it shows what's new and
  how to update by redeploying.
- GameVault is now also published as a ready-to-run image at
  ghcr.io/hazarduz/gamevault, alongside the existing build-from-source option.
