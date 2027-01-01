# agistra.dev-web

The public marketing site for [Agistra](https://github.com/Agistra/agistra.dev) — a free,
open-source multi-agent hub for Claude Code, Cursor, GitHub Copilot, and Codex.

## Tech Stack

- **Framework:** Astro 4.x (SSG)
- **Interactive components:** React 18
- **Content:** Markdown, via Astro content collections
- **Hosting:** GitHub Pages
- **CI/CD:** GitHub Actions

## Development

### Prerequisites

- Node.js 20+
- npm

### Install dependencies

```bash
npm install
```

### Run development server

```bash
npm run dev
```

The site will be available at `http://localhost:4321/agistra.dev-web/`.

### Build for production

```bash
npm run build
```

The static output will be generated in the `dist/` directory.

### Preview production build

```bash
npm run preview
```

### Pageview counting (optional)

The site can emit a [GoatCounter](https://www.goatcounter.com) pageview script — cookie-free,
no localStorage, no personal data — on production builds only. The production build on GitHub
Pages gets `PUBLIC_GOATCOUNTER_CODE` from `.github/workflows/deploy.yml`, already set to the
live site's code (`agistra-dev`). A local build stays script-free unless you copy `.env.example`
to `.env` and set `PUBLIC_GOATCOUNTER_CODE` yourself before running `npm run build`.

## Deployment

Deployment is fully automated via GitHub Actions (`.github/workflows/deploy.yml`):

1. Push to `main`
2. GitHub Actions runs `npm ci && npm run build`
3. The `dist/` folder is deployed to GitHub Pages

The same workflow also rebuilds the site every day at 04:17 UTC, so a new release shows
without a push. GitHub turns off scheduled runs in a public repository after 60 days
without activity; turn the workflow on again from the Actions tab if that happens.

### Progress page

`/progress/` is built only when `progressLive` in `src/data/site.ts` is `true`. It reads
`progress.json` from the newest public Agistra/agistra.dev release that has a valid one,
and fails the build when none has. After each deploy the `check` job compares the live
page's version with the latest release.

To preview it from a local file, without changing the setting:

```bash
PROGRESS_FILE=path/to/progress.json PROGRESS_LIVE=true npm run build && npm run preview
```

## License

See [LICENSE](LICENSE).
