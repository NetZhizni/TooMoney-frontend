# Contributing to TooMoney

Thanks for helping. Issues and pull requests are welcome in English or Ukrainian.

## Before you start

- **Bugs:** open an issue with the steps, what you expected and what happened, and your browser and device. Say whether you use offline mode or a server.
- **Features:** open an issue first to talk it through, so a pull request doesn't go in a direction the project won't take.
- **Security problems:** don't open a public issue, see [SECURITY.md](SECURITY.md).

## Setting up

You need Node.js 26.14 or newer.

```bash
npm install
npm run dev   # http://localhost:8099
```

On the first screen, choose offline mode to work without a server. For sync, the family and receipt scanning, run the [backend](https://github.com/NetZhizni/TooMoney-backend) on port 3100: the dev server proxies `/api` to it.

Read [docs/architecture.md](docs/architecture.md) for how the data flows, and [DESIGN.md](DESIGN.md) before any UI work.

## Checks

Run all three before opening a pull request. A pull request gets a build and a Firebase preview, while the type check and the tests run on `main` after the merge, so a failure there blocks the release.

```bash
npm run type-check   # strict TypeScript, the only lint step
npm test             # Vitest
npm run build
```

Tests run in Node against a real Dexie database (`fake-indexeddb`), so plain `.ts` modules are testable, `.vue` components aren't. A design-token test fails on raw pixel font sizes, off-scale spacing and hard-coded colors in component styles: use the tokens in `src/styles/_tokens.scss`.

## Code style

- No semicolons, single quotes, 2-space indent. There's no Prettier, so match the code around you.
- TypeScript is strict, with `noUnusedLocals`, `noUnusedParameters` and `erasableSyntaxOnly`: no `enum`, `namespace` or constructor parameter properties.
- Every read and write goes through Dexie and the stores, never straight to the network.
- A Dexie schema change is a new `this.version(N)` block. Never edit an existing version.
- Text goes through i18n. Add a new key to `src/i18n/locales/en.ts` (it defines the key type) and to every other locale file. If you can't translate it, use the English text and say so in the pull request.

## Translations

Each language is one flat file in [src/i18n/locales](src/i18n/locales). To improve a translation, edit that file. To add a language, copy `en.ts` and translate it, add the language to `Locale`, `LOCALES` and `LOCALE_NAMES` in `src/i18n/locale.ts`, add its flag to `public/flags/`, and add its icon search words in `src/icons/keywords/` (the type requires a word list for every icon concept).

## Versions and the changelog

The version in `package.json` goes up with every change to what ships (`src/`, `public/`, `plugins/`, `index.html`, the Vite config, dependencies): MINOR for a feature, PATCH for anything else. Docs, tests and CI alone don't change it.

```bash
npm version patch --no-git-tag-version   # or minor
```

With the bump, add a section for the new version to [`CHANGELOG.md`](CHANGELOG.md), in the [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format:

```markdown
## [1.2.1] - 2026-12-20

### Fixed
- What the people who use the app notice, not which files changed.
```

If your branch already bumped the version, add to its section instead of bumping again. `npm test` checks that the section is there.

Don't create version tags or releases yourself: once the merged commit passes the checks, CI tags it `v<version>`, publishes a GitHub release with the version's changelog section and builds the Docker images.

## Commits and pull requests

- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org): `feat:`, `fix:`, `perf:`, `refactor:`, `docs:`, `test:`, `ci:`, `chore:`.
- Keep a pull request to one change, and say how you tested it. For UI changes, add a screenshot in light and dark themes.
- If the change alters what the README shows, regenerate its screenshots with [scripts/readme-media](scripts/readme-media).

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE).
