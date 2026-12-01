# ☁️ Deployment

The site is a static, zero-knowledge web app. Hosting is the only infrastructure:
a CDN serving `dist/`. The source is fully usable and self-hostable.

## Pieces

| File                            | Role                                                                                                |
| ------------------------------- | --------------------------------------------------------------------------------------------------- |
| `vercel.json`                   | Hosting config: build command (`npm run build:db && npm run build`), output dir, SPA rewrite, strict security headers. |
| `.github/workflows/release.yml` | Builds a static bundle and attaches it to a **GitHub Release** for offline / local use.             |

## One-time setup to go live

1. **Import the repository in Vercel** (Dashboard → *Add New…* → *Project*).
   Vercel automatically picks up `vercel.json` for the build command, output
   directory (`dist`), SPA rewrite, and security headers — no extra GitHub
   Actions secrets or deploy workflows are required.
2. **Optional custom domain**: attach your domain (e.g.
   `pii-data-sanitizer.tsprock.dev`) under *Project Settings → Domains*.
3. Push to `main` → Vercel publishes the live site automatically; PRs get
   preview URLs automatically.

## Offline / local bundle (no Node required)

`release.yml` produces a downloadable, fully static build for users who want
to run the sanitizer locally without installing Node / npm:

- **Trigger**: push a tag matching `v*` (e.g. `git tag v0.1.0 && git push --tags`),
  or run the workflow manually via *Actions → Release prebuilt bundle → Run
  workflow* and supply a tag name.
- **Artifact**: a `pii-data-sanitizer-<version>.zip` (plus `.tar.gz` and a
  SHA-256 checksum file) attached to a GitHub Release. The archive contains
  the built `dist/` and a `RUN_LOCALLY.md` with one-liners for Python /
  `npx serve` / Docker.
