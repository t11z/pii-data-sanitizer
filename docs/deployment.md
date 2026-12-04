# ☁️ Deployment

The site is a static, zero-knowledge web app. Hosting is the only infrastructure:
a CDN serving `dist/`. The source is fully usable and self-hostable.

## Pieces

| File                            | Role                                                                                                |
| ------------------------------- | --------------------------------------------------------------------------------------------------- |
| `vercel.json`                   | Hosting config: build command (`npm run build:db && npm run build`), output dir, SPA rewrite, strict security headers. |
| `.github/workflows/release.yml` | Builds a static bundle and attaches it to a **GitHub Release** for offline / local use.             |
| `.github/workflows/release-please.yml` | Keeps a release PR open on `main`; merging it tags the release, creates the GitHub Release and runs `release.yml`. |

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

- **Trigger**: merging the release PR that
  [release-please](https://github.com/googleapis/release-please) keeps open on
  `main` (`chore(main): release X.Y.Z`). The merge bumps `package.json`,
  prepends the entry to `CHANGELOG.md`, creates the `vX.Y.Z` tag and GitHub
  Release, and `release-please.yml` then calls `release.yml` for that tag (a
  tag created with `GITHUB_TOKEN` does not trigger tag-push workflows). Pushing
  a tag matching `v*` by hand, or running the workflow via *Actions → Release
  prebuilt bundle → Run workflow* with a tag name, still works.
- **Versioning**: Conventional Commits decide the bump — `fix:` → patch,
  `feat:` → minor, `feat!:` / `BREAKING CHANGE:` → major.
- **Releasing**: the release PR is opened with `GITHUB_TOKEN`, so the CI run
  release-please starts on it does not count as a PR check. Close and reopen
  the PR to get a counting CI run, wait for it to pass, then merge. If
  release-please updates the PR afterwards, close and reopen it again. The
  repository setting *Settings → Actions → General → Allow GitHub Actions to
  create and approve pull requests* must be enabled.
- **Artifact**: a `pii-data-sanitizer-<version>.zip` (plus `.tar.gz` and a
  SHA-256 checksum file) attached to a GitHub Release. The archive contains
  the built `dist/` and a `RUN_LOCALLY.md` with one-liners for Python /
  `npx serve` / Docker.
