# AGENTS.md

Guidance for AI coding agents working in this repository. It is meant to be read
before making changes. When this file and the code disagree, the code wins — and
please update this file accordingly for any major changes you make or if this is
wrong and needs to be updated.

Human contributors should start with [CONTRIBUTING.md](./CONTRIBUTING.md) for
setup, testing, and style guidance; this file focuses on repository-specific
context for agents.

Some agent harnesses, such as Claude Code, look for a `CLAUDE.md` file. In this
repository `CLAUDE.md` is a symlink to `AGENTS.md`, so the guidance is identical.
If your harness read `CLAUDE.md`, you are in the right place.

## What this project is

Voyager is a desktop web browser built with Electron. The main process owns the
browser state, each tab is a sandboxed `WebContentsView`, and the browser chrome
(tabs, toolbar, menus) is a React renderer running in its own view.

The README warns that the project is largely AI-written and human-reviewed. Treat
existing patterns and comments as intentional unless you have evidence otherwise.

Authoritative versions live in `package.json`. Do not trust version numbers in
prose (including this file) over the manifests.

- Runtime: Node.js >= 22.12 (CI uses 26.14.0)
- Main process: TypeScript, Electron
- Chrome UI: React, Zustand, Tailwind CSS
- Build: electron-vite / Vite
- Tests: Playwright (E2E) and `node --test` (unit)
- License: GPL-3.0-or-later (see package.json)

## Fast start

```bash
npm ci                     # uses legacy-peer-deps from .npmrc
npm run dev                # electron-vite dev
npm run build              # compile main, preloads, and renderers into out/
```

If Electron fails to start because its binary was not downloaded:

```bash
node node_modules/electron/install.js
```

Common commands:

| Command                      | Purpose                                                  |
| ---------------------------- | -------------------------------------------------------- |
| `npm run typecheck`          | `tsc --noEmit` across main, preload, renderer, tests     |
| `npm run lint`               | ESLint                                                   |
| `npm run lint:fix`           | ESLint with autofix                                      |
| `npm run format`             | Prettier write                                           |
| `npm run format:check`       | Prettier check (CI does not run this, but keep it clean) |
| `npm run test:unit`          | Unit tests via `node --experimental-strip-types`         |
| `npm run test:e2e`           | Playwright E2E suite                                     |
| `npm run validate:workflows` | Validates GitHub Actions workflow YAML                   |
| `npm run dist:*`             | Platform packaging; not needed for normal changes        |

E2E builds the app in `tests/e2e/global-setup.ts`, so a fresh checkout does not
need a separate `npm run build` before `npm run test:e2e`. CI runs E2E under
`xvfb` on Linux.

## Repository map

```text
src/main/        Electron main process; the source of truth for browser state
src/preload/     contextBridge APIs for the chrome UI and page-level tab helpers
src/renderer/    React chrome UI, settings page, and start page
src/shared/      Types, constants, IPC channel names, and pure helpers
tests/e2e/       Playwright tests and fixtures
tests/unit/      node:test unit tests
build/           Packaging resources (icons, entitlements)
.github/         Workflows, scripts, issue/PR templates
out/             Generated build output (never edit or commit)
```

Important main-process areas:

- `src/main/index.ts` — app startup, single-instance handling, launch URLs,
  privileged `voyager://` scheme, shutdown flush.
- `src/main/window/` — `WindowController` (chrome view + active tab view),
  layout, settings window, window registry.
- `src/main/tabs/TabManager.ts` — tab lifecycle, ordering, session state,
  navigation, and tab state broadcasts.
- `src/main/ipc/register.ts` — all IPC handlers.
- `src/main/store/` — typed, debounced JSON stores per profile.
- `src/main/profiles/` — profile registry and per-profile Electron sessions.

## Architecture

### Processes and windows

- `BaseWindow` + `WebContentsView` are used instead of `BrowserWindow`.
- A `WindowController` owns one fixed-height chrome view and any number of tab
  views. `TabManager` owns the tab entries. The active tab fills the area below
  the chrome; split view adds a second tab view.
- Every view uses `contextIsolation: true`, `nodeIntegration: false`, and
  `sandbox: true`. Keep it that way.
- Preload entry points are:
  - `src/preload/index.ts` — trusted browser chrome and settings UI.
  - `src/preload/tab.ts` — page-level tab helpers.
- Each preload is built as a self-contained bundle (`isolatedEntries: true`)
  because sandboxed preloads cannot `require()` shared chunks.

### IPC

- `src/shared/ipc-channels.ts` is the single source of truth. The chrome preload
  only exposes channels listed there, and `ALL_IPC_CHANNELS` builds the allowlist.
- Register handlers directly in `registerIpcHandlers()` in
  `src/main/ipc/register.ts` with
  `ipcMain.handle(IpcChannels.ChannelName, (event, ...args) => ...)`.
- Resolve the owning profile inside each handler with `profileFor(event)` (or
  `profileForSender(sender)`). Validate arguments in the handler; for example,
  `SettingsSet` checks the key against `supportedSettings`.
- Do not expose `ipcRenderer` directly. Add a narrow method to the preload API,
  its types in `src/shared/types.ts`, and a handler in the main process.
- Main pushes state to renderers with `IpcChannels.*StateChanged`; renderers
  should mirror snapshots, not invent local state that main does not know about.

### Persistence and profiles

- `Store<T>` (`src/main/store/Store.ts`) reads a JSON file once, merges it over
  defaults, and writes atomically with a 250 ms debounce. `flushAllStores()` runs
  on quit.
- Stores are profile-scoped. The default profile uses the top-level userData
  directory for backwards compatibility; named profiles live under
  `userData/profiles/<id>`.
- Incognito sessions are in-memory but inherit the owning profile's proxy,
  spellcheck, user agent, and content-blocking settings. Keep private browsing
  state and autofill data separate from the owning profile's persisted data.
- `sessionForProfile()` and `ensureProfileSession()` handle partitions and
  per-session integrations (permissions, proxy, user agent, content blocking).

### Web UI

- React components live in `src/renderer/src/components/`; global UI state is in
  `src/renderer/src/state/` (Zustand stores).
- The chrome renderer is not a web page sandbox: it is trusted UI, but it still
  uses the preload bridge rather than Node APIs.
- Use existing Tailwind and component patterns. Prefer the shared helpers in
  `src/renderer/src/lib/` over ad-hoc DOM/event code.
- `src/shared/` must stay process-agnostic: no Electron, DOM-only, or Node-only
  imports there.

### Extension compatibility (future work)

Chrome extension support is **not part of `master` yet**; it is being developed
on the `feat/browser-extensions` branch. On `master`, do not assume these exist:

- `src/main/extensions/`
- `src/shared/extensionApi.ts`
- `src/preload/extensionCompat.ts` or `src/preload/extensionPanel.ts`
- `tests/e2e/extensions.spec.ts`, `tests/e2e/fixtures/extensions/`, or the
  `liveExtensionPage()` E2E helper

When that work lands, extend this document with its invariants rather than
building on files that are absent here.

## Conventions

- TypeScript is strict, with `noUnusedLocals`, `noUnusedParameters`, and
  `noFallthroughCasesInSwitch`. Fix type errors instead of weakening types.
- Path aliases: `@shared/*` → `src/shared/*`, `@renderer/*` →
  `src/renderer/src/*`. Main-process code usually uses relative imports.
- Prettier: no semicolons, single quotes, 100-column width, no trailing commas,
  two-space indentation, LF line endings.
- Prefer `type` imports, as enforced by the ESLint config. Prefix intentionally
  unused parameters with `_`.
- Comments should explain _why_, especially around Electron/Chrome quirks.
  Existing comments document non-obvious workarounds; preserve them unless the
  workaround is removed.
- Avoid new dependencies. If one is unavoidable, explain why in the PR.
- Do not edit `out/`, `dist/`, `test-results/`, or `playwright-report/`.

## Translations / i18n

- User-visible UI strings should be translatable. Source strings live in `src/shared/i18n/locales/en.json`; translated locales live beside it (for example `es.json`, `fr.json`, `zh-CN.json`, `zh-TW.json`).
- Use the shared i18n helper (`t('key')` from `src/shared/i18n` / renderer `useI18n()`) instead of hardcoding new UI text. Keep keys stable and namespaced (e.g. `menu.*`, `settings.*`, `common.*`).
- When adding a string, add it to `en.json` first. Translations are managed in Weblate (file mask `src/shared/i18n/locales/*.json`, base file `en.json`); no in-repo sync config is required.
- To add a language: add the locale to `SUPPORTED_LOCALES`/`LOCALE_LABELS` in `src/shared/i18n/types.ts` and add `src/shared/i18n/locales/<locale>.json` (plus any Weblate language alias if the file name differs from Weblate's code). More languages can be added later without changing the i18n structure.

## Common tasks

### Add a browser IPC command

1. Add the channel to `IpcChannels` in `src/shared/ipc-channels.ts` (the allowlist
   updates automatically).
2. Add request/response types to `src/shared/types.ts` if needed.
3. Register an `ipcMain.handle(IpcChannels.YourChannel, ...)` handler in
   `registerIpcHandlers()` in `src/main/ipc/register.ts`. Resolve the profile
   with `profileFor(event)` and validate every argument inside the handler.
4. Expose a narrow method in `src/preload/index.ts`.
5. Wire the renderer store/component to the preload method.
6. Add an E2E test when behavior is user-visible.

### Add a profile setting

1. Add the field to `UserPreferences` in `src/shared/types.ts`.
2. Add its default to `SettingsShape` / settings defaults in
   `src/main/store/settings.ts`.
3. Allow it in the `supportedSettings` set and handle it in
   `IpcChannels.SettingsSet` in `src/main/ipc/register.ts`. Apply side effects
   there (broadcast the new preferences, update live windows/sessions).
4. Add UI in the settings page.
5. Cover it with an E2E test if it is user-visible.

### Write E2E tests

- Use the `test`/`expect` fixtures from `tests/e2e/fixtures.ts`. They manage a
  temporary user-data directory, downloads directory, and a local HTTP server.
- Navigate through `voyager.navigate(...)` or the chrome page; use
  `pollUntil`/Playwright expectations instead of fixed sleeps.
- Do not hardcode server ports; `tests/e2e/helpers/server.ts` assigns them.
- Tests run in parallel on CI Linux. Avoid ordering assumptions, OS-specific
  paths, and shared mutable files.

## Before pushing

Run the same gates as CI:

```bash
npm run typecheck
npm run validate:workflows   # only necessary when touching .github/
npm run lint
npm run test:unit
npm run build
npm run test:e2e             # or the relevant spec locally
```

Also run `npx prettier --check <files>` (or `npm run format`) for changed files.

CI expects:

- `typecheck` passes.
- workflows validate (if changed).
- ESLint passes.
- unit tests pass.
- build succeeds.
- Playwright E2E passes. CI retries once; a flaky failure is still worth fixing.
- The PR title and every commit follow Conventional Commits (see
  [Commit messages](#commit-messages)). Husky/commitlint enforces commits
  locally.
- Socket Security reports no vulnerable dependencies.

## Git and PR workflow

- Branch from `master`; open PRs against `master`.
- Keep each commit focused and self-contained. Do not mix unrelated refactors
  into a fix.
- Never commit `node_modules`, build output, test artifacts, local user data, or
  secrets.
- Do not force-push shared branches unless the PR explicitly expects a rebase.
- Fill in the PR template: what changed, why, and how it was tested. Link issues
  with `Fixes #...` when applicable.
- If a workflow or CI script changes, run `npm run validate:workflows` and
  mention it in the PR.
- Do not merge or modify `master` from an agent session; leave that to the
  maintainer.

## Commit messages

Format: `type(scope): summary`. Keep the summary imperative, lowercase, and
under about 72 characters; do not end it with a period. The scope is optional
but strongly preferred for anything narrower than a repository-wide change.
Use kebab-case.

Types:

| Type       | Use for                                                 |
| ---------- | ------------------------------------------------------- |
| `feat`     | A user-visible feature                                  |
| `fix`      | A bug fix                                               |
| `docs`     | Documentation only                                      |
| `refactor` | Code change that neither fixes a bug nor adds a feature |
| `perf`     | Performance improvement                                 |
| `test`     | Tests only                                              |
| `build`    | Build system, bundling, or dependencies                 |
| `ci`       | CI configuration and workflows                          |
| `chore`    | Maintenance that does not fit the above                 |
| `style`    | Formatting or whitespace only                           |
| `revert`   | Reverting a previous commit                             |

Scopes used in this repository:

| Scope                                                                                     | Area                                            |
| ----------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `tabs`, `window`, `menu`, `omnibox`, `split-view`, `shortcuts`                            | Browser chrome, windows, and tab behavior       |
| `ui`, `settings`, `start`                                                                 | React renderer, settings page, and start page   |
| `bookmarks`, `history`, `downloads`, `autofill`, `incognito`, `profiles`                  | Browsing data, private browsing, and profiles   |
| `permissions`, `certificates`, `content-blocking`, `proxy`, `url`, `search`, `user-agent` | Networking, security, and navigation            |
| `ipc`, `store`, `protocol`, `launch`                                                      | Main-process plumbing, persistence, and startup |
| `build`, `release`, `workflows`, `manifest`, `deps`, `deps-dev`                           | Tooling, packaging, and dependency updates      |
| `e2e`                                                                                     | Playwright tests and helpers                    |

Match the scope to the subsystem or directory you touched. Use the same scope in
the PR title as the primary commit. For a breaking change, add `!` after the
type or scope (`feat(tabs)!: ...`) and explain it in a `BREAKING CHANGE:` footer.

This cheatsheet is adapted from qoomon's Conventional Commits cheatsheet:
<https://gist.github.com/qoomon/5dfcdf8eec66a051ecd85625518cfd13>.

When an AI agent materially assists with a commit, add an `Assisted-by:` trailer
using the Linux kernel's Assisted-by tag format:

```text
Assisted-by: [model creator] [model name]
```

For example: `Assisted-by: Claude Opus 5.5`.

## Security notes

- Keep `contextIsolation`, `sandbox`, and `nodeIntegration: false` on every
  renderer.
- Validate IPC senders, arguments, URLs, and file paths in the main process.
  Renderer checks are UX only.
- Treat web content and imported files (for example themes) as untrusted input.

## Known gotchas

- README stack versions can lag `package.json`; use the manifests.
- Electron downloads its binary lazily. In a fresh worktree, `npm ci` may need
  `node node_modules/electron/install.js` before `npm run dev`.
- `voyager://` is registered as a privileged scheme before app ready. Do not
  move or duplicate that registration.
- The app is single-instance: a second launch forwards URLs to the running
  process via `second-instance` (Windows/Linux) or `open-url` (macOS).
- Store writes are debounced; tests and shutdown paths must allow for
  `flushAllStores()`.
- The E2E suite uses temporary profiles. Never point tests at
  `~/Library/Application Support/voyager`.
- Linux CI runs headless under `xvfb`; window-geometry and focus assumptions can
  differ from local macOS.

## Where to start reading

For a typical browser change:

1. `src/shared/ipc-channels.ts` and `src/shared/types.ts`
2. `src/main/ipc/register.ts`
3. `src/preload/index.ts`
4. The relevant main subsystem under `src/main/`
5. The renderer store/component under `src/renderer/src/`

## Definition of done

A change is ready when it:

- Solves the stated problem without unrelated churn.
- Preserves Electron security settings and permission gating.
- Passes typecheck, lint, unit tests, build, and relevant E2E tests.
- Includes tests for user-visible behavior.
- Has a clear Conventional Commit message and an accurate PR description.
