# FrogGame VPS deployments

Automatically clean up FrogGame images and build cache after every successful VPS deployment. Keep production and one distinct rollback.

1. Before building, verify the VPS Docker endpoint. Record the healthy `froggame` container's full image ID, existing rollback ID, build cache IDs and free disk space. Tag the outgoing image before Compose can replace its tag. Preserve the existing rollback until the new release passes checks.
2. Confirm the running container uses the intended build and `http://127.0.0.1:3000/` returns HTTP 200. If deployment or verification fails, preserve recovery images and skip cleanup.
3. Keep the running image and the last healthy image it replaced under `froggame-froggame:rollback`. On a same-image redeploy, keep the existing distinct rollback. If the previous version is uncertain, preserve candidates and report the ambiguity.
4. Verify ownership by service and full image ID. The `froggame` Compose project also runs DownloadJe and Caddy. Never select by project name alone. Check current and legacy FrogGame repositories and untagged builds. Remove only verified obsolete tags or untagged IDs with `docker image remove --no-prune`. Recheck references immediately before removal. Skip shared images and anything referenced by a running or stopped container.
5. Remove only reclaimable, unshared FrogGame build cache. Use a dedicated disposable builder or verify exact cache IDs against the build records and layer dependencies. On a shared builder, preview the exact ID filter with `docker buildx du` and use that same filter for `docker buildx prune`. Skip uncertain entries. Never force image deletion, prune globally, or touch volumes, other projects or running services during cleanup.
6. Recheck HTTP status and retained image IDs. Report production, rollback, deleted or skipped items and the measured change in VPS free space.
