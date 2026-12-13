# Publishing the Phaedra website

This directory builds a static product site for **https://phaedra.nxkoo.dev/**. It is separate from the executable, its local console and the interactive API reference. Building or previewing it does not require a gateway, a provider account, a running model or a token.

**Publish only the contents of `website/dist/`.** The root `dist/dashboard/` is the local application's control plane. Never upload the checkout, a gateway configuration, a credentials file, a ledger, logs, a real provider trace or a developer's home directory.

## Build and preview

Use Bun 1.4.5 or later. Run these commands **from the repository root** in a clean checkout. The site generator uses Bun and the tracked assets. It does not need a dependency install to build the static output.

```sh
bun run --cwd website build
bun run --cwd website preview
```

Open **http://127.0.0.1:4173/**. Press Ctrl+C in that terminal to stop the preview. Rebuild after editing: this server serves the generated files; it is not a watcher. Opening HTML from disk will not reproduce the root-relative URLs or search request.

For automatic rebuild and browser reload during edits, run:

```sh
bun run --cwd website dev
```

Open **http://127.0.0.1:4174/**. This is a loopback-only development server.
Live-reload code is injected in its responses and is never written to the published files.
### Verification

```sh
bun run --cwd website test
```

To run browser checks, install the repository's locked development dependencies and provide a compatible Chromium browser. Use a local browser channel if Chromium is not installed in Playwright's browser cache:

```sh
bun install --frozen-lockfile
bun run --cwd website test:browser
```

On Windows with Edge installed, select that channel for the check:

```powershell
$env:PHAEDRA_BROWSER_CHANNEL = 'msedge'
bun run --cwd website test:browser
```

A missing browser is not a successful test. Use a browser-equipped environment before approving the publish. No provider credentials belong in a website build, preview or test job.

## Static host configuration

| Setting | Value |
| --- | --- |
| Project root | Repository root, not `ui/` |
| Build command | `bun run --cwd website build` |
| Publish directory | `website/dist` |
| Runtime / server functions | None |
| Site origin | `https://phaedra.nxkoo.dev` |
| Directory index | `index.html` |
| Missing path | Serve `/404.html` with status **404** |
| Environment secrets | None |

1. Build a preview from the reviewed revision, or upload a local build to a staging host. For a manual upload, put the **contents** of `website/dist` at the site root. The first file should be `/index.html`, not `/dist/index.html`.
2. Use directory indexes. A direct request for `/docs/api/` must resolve to `docs/api/index.html`. Redirect slashless document paths to the slash form. Do not enable a catch-all rewrite to the home page. The guides are independent HTML documents.
3. Serve files with their correct types, including JavaScript, CSS, JSON, XML, SVG, PNG and JPEG. Use revalidation or short caching for HTML, search data and unversioned assets. Publish them together to avoid mixing old search results with new pages.
4. Verify the preview first. When ready to go live, add **only** `phaedra.nxkoo.dev` in the static host's custom-domain settings. Follow its domain verification and DNS target for that exact hostname. Leave the apex and unrelated records untouched. Wait for a valid HTTPS certificate before announcing the site.
5. Repeat the checks below over HTTPS. Keep the previous working static artifact or host revision for rollback. If a deployment fails, restore that artifact and invalidate stale cached responses. Do not roll back the gateway or modify user data.

The host must serve this site at the **root of a hostname**, not a project path like `/Phaedra/`. There is no reason to route requests to a local port, proxy inference, issue API keys or expose the console. The website's `/docs/` contains public guides. The URL `http://127.0.0.1:8787/docs` is the interactive reference on each user's machine.

## Release checklist

- Check the home page, the mobile navigation, the console screenshot viewer, the installation examples and the links to GitHub. Confirm the screenshots contain only synthetic data.
- Open `/docs/`, then reload a deep link such as `/docs/routing/#custom`. Test previous/next, keyboard navigation, copy, search and the 404 recovery links. Check both a phone viewport and a desktop window.
- Inspect the public artifact. It should contain static pages, assets, the search index, robots file and sitemap. There must be no live gateway settings, secret values, local absolute paths, environment files or development state. Text references to local paths and variable **names** in guides are intentional.
- Check the final URL after following redirects from `/docs/api` and `/docs/api/index.html`: both should land on `/docs/api/`. The sitemap should list the homepage, the guide directory and every guide once, not the error page or file aliases. Check that each URL has a matching canonical and social URL. Confirm that `/docs/#install` still leads to the installation instructions.
- Inspect the homepage's site name and the guides' breadcrumbs in the rendered HTML. Confirm `/assets/share.png` serves the 1200 × 630 preview, and that a missing route returns 404 with `noindex` instead of sharing the homepage. Local site features must not contact another origin or a user's loopback server.
- Confirm that download links target the published release, not an unverified branch or arbitrary binary. Check the platform archives and checksum manifest before updating version text.

For a quick response check, run this against the local preview. Change the base URL only when testing an actual staging or production deployment. Use `curl.exe` for Windows PowerShell if `curl` is an alias.

```sh
base=http://127.0.0.1:4173
for path in / /docs/ /docs/api/ /assets/search.json /assets/share.png /sitemap.xml /robots.txt /no-such-page/; do
  curl -sS -o /dev/null -w '%{http_code} %{url_effective}\n' "$base$path"
done
```

Expect 200 for each existing file or directory and 404 for the last path.

## Editing and keeping the docs accurate

- `src/metadata.ts` defines the production origin, social previews and structured data. `src/site.ts` defines the release link, home page and shared layout. `src/build.ts` assembles the output from an explicit set of files. The screenshot source is `docs/screenshots/` at the **repository root**. Keep this directory available during the build.
- `website/docs/content.json` is the public guide source. Each entry in `pages` has `section`, `slug`, a short navigation `title`, a descriptive `headline`, a plain-text `summary` and `blocks`. Use the headline to name the task and the summary to explain the outcome. The guide directory, page headings, search and link previews use this same copy. The array order controls navigation. Keep `getting-started` first. Every heading needs a unique, stable `id` within its page.
- Use the existing `p`, `h2`, `list`, `note` and `code` shapes. Prose supports inline code and links. Use `/docs/<slug>/#<id>` for cross-links. Do not embed HTML or credentials. Rebuild instead of editing generated HTML or the search index.
- Keep examples aligned with `src/cli/commands/`, `src/cli/setup-config.ts`, `src/contracts.ts`, `src/catalog.ts`, `src/runtime.ts`, `src/http/` and the release artifacts. Check CLI help, validate example JSON offline, and exercise request bodies with fixture providers. A mock provider is not proof of live account access.
- The initial guides target [v0.1.0-rc.1](https://github.com/Nxkoo/Phaedra/releases/tag/v0.1.0-rc.1) ([8757582](https://github.com/Nxkoo/Phaedra/commit/875758242fdff7ef216d717dd548cd62a7f56aa7)). The CLI guide explicitly distinguishes [source revision 99f2920](https://github.com/Nxkoo/Phaedra/commit/99f292026054f860f337469ea2ff47dfeca4bc8b). The source package version alone does not prove a change shipped.
- When a release changes, update release links, archive filenames, checksums guidance and source comparisons together. Recheck the public examples against the **tagged** CLI and API as well as the development branch.
- If the build reports unexpected output, inspect it and use a clean checkout or move the existing output aside. Do not add unknown files to the upload or force-delete an unchecked directory.
