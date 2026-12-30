# Web Deploy and Cloudflare Cache Purge

Use when: deploying a web build to a host behind Cloudflare, or players still get stale files after a deploy.

Script paths are relative to the `package-and-ship` skill folder. Run commands from the game project and prefix them with that folder.

## Deploy

1. Run the browser QA gates and the shipping security scan on the production build.
2. Deploying is a live publish. Show the user what will go where and wait for explicit approval.
3. Deploy `dist/` with the project's own hosting tool. Do not publish container images to Docker Hub.

## Purge

1. Purge only what changed. Vite hashes file names under `assets/`, but `index.html` and files copied from `public/` (such as `assets/intro.mp4`) keep their names.
2. Prefer `--urls`. `--everything` evicts the whole zone, including other sites on it.
3. Run the script without `--apply` to show the plan, then add `--apply` after approval.
4. Reload the live URL and confirm the new build is served.

Set `CLOUDFLARE_API_TOKEN` (Cache Purge permission only) and `CLOUDFLARE_ZONE_ID` in the environment. Never pass them as flags or commit them.

## Script

```bash
node scripts/purge_cloudflare_cache.mjs (--urls <url,url> | --everything) [--apply]
```

Run `node scripts/purge_cloudflare_cache.mjs --help` for options and exit codes.
