# AGENTS.md

Guidance for AI coding agents working in this repository. It is meant to be read
before making changes. When this file and the code disagree, the code wins — and
please update this file.

## What this project is

Voyager is a desktop web browser built with Electron. The main process owns the
browser state, each tab is a sandboxed `WebContentsView`, and the browser chrome
(tabs, toolbar, menus) is a React renderer running in its own view. Voyager also
ships a fairly complete Chrome extension compatibility layer.

The README warns that the project is largely AI-written and human-reviewed. Treat
existing patterns and comments as intentional unless you have evidence otherwise.

Authoritative versions live in `package.json`. Do not trust version numbers in
prose (including this file) over the manifests.

- Runtime: Node.js >= 22.12 (CI uses 26.14.0)
- Main process: TypeScript, Electron
- Chrome UI: React, Zustand, Tailwind CSS
- Build: electron-vite / Vite
- Tests: Playwright (E2E) and `node --test` (unit)
- License: MIT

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
src/preload/     contextBridge APIs for chrome UI, tabs, and extension pages
src/renderer/    React chrome UI, settings page, start page, extension menu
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
- `src/main/ipc/register.ts` — all IPC handlers, including browser and extension
  bridges.
- `src/main/store/` — typed, debounced JSON stores per profile.
- `src/main/profiles/` — profile registry and per-profile Electron sessions.
- `src/main/extensions/` — installation, CRX handling, updates, service-worker
  IPC, site access, tab projection, and the emulated `chrome.*` APIs.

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
  - `src/preload/extensionCompat.ts` — Chrome extension API shim.
  - `src/preload/extensionPanel.ts` — restricted extension popup/panel.
- Each preload is built as a self-contained bundle (`isolatedEntries: true`)
  because sandboxed preloads cannot `require()` shared chunks.

### IPC

- `src/shared/ipc-channels.ts` is the single source of truth. The chrome preload
  only exposes channels listed there, and `ALL_IPC_CHANNELS` builds the allowlist.
- Browser-facing IPC must be registered with `handleBrowser` in
  `src/main/ipc/register.ts`; it rejects callers from `chrome-extension://`
  documents. Extension-facing IPC uses `handleExtension`, which validates the
  sender is an extension page or worker.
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
  per-session integrations (permissions, proxy, user agent, extensions,
  content blocking).

### Web UI

- React components live in `src/renderer/src/components/`; global UI state is in
  `src/renderer/src/state/` (Zustand stores).
- The chrome renderer is not a web page sandbox: it is trusted UI, but it still
  uses the preload bridge rather than Node APIs.
- Use existing Tailwind and component patterns. Prefer the shared helpers in
  `src/renderer/src/lib/` over ad-hoc DOM/event code.
- `src/shared/` must stay process-agnostic: no Electron, DOM-only, or Node-only
  imports there.

### Chrome extensions

This is a large compatibility surface. The rule is: emulate Chrome semantics,
not just the happy path.

- `src/main/extensions/extensions.ts` installs and loads extensions.
- `src/main/extensions/api/` implements emulated `chrome.*` namespaces. Each
  namespace registers handlers through `registerExtensionApiHandler` and is
  listed in `src/main/extensions/api/index.ts`.
- `src/shared/extensionApi.ts` describes the API schema (events, methods,
  fallbacks) used by the shim. Keep it in sync with the main handlers.
- `src/preload/extensionCompat.ts` installs the `chrome` object, routes calls to
  main, reconnects persistent ports, and provides fallbacks.
- Site access is gated by `src/main/extensions/siteAccess.ts`. The default is
  `click`, so an extension may not have access to the current page's URL.
  Existing tabs must still resolve through `tabs.get`/`getCurrent`/`getSelected`;
  redact `url`, `pendingUrl`, `title`, and `favIconUrl` when access is denied
  rather than returning `null`. Returning `null` for an existing tab breaks real
  extensions.
- `chrome.storage` must emit both the namespace event
  (`chrome.storage.onChanged`) and the per-area events
  (`chrome.storage.local.onChanged`, `.sync`, `.session`, `.managed`). Extensions
  such as Bitwarden subscribe to the per-area event.
- Long-lived `runtime.connect` ports can reconnect after a service-worker
  restart. The reconnect proxy in `extensionCompat.ts` covers known Bitwarden
  port names; add new names deliberately and queue messages while disconnected.
- Extension pages are untrusted relative to the browser: browser-management IPC
  is unavailable to them by design.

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

## Common tasks

### Add a browser IPC command

1. Add the channel to `IpcChannels` in `src/shared/ipc-channels.ts` (the allowlist
   updates automatically).
2. Add request/response types to `src/shared/types.ts` if needed.
3. Register a `handleBrowser(...)` handler in `src/main/ipc/register.ts`.
   Validate every argument and resolve the profile from the sender.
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

### Add or fix a `chrome.*` API

1. Add the namespace shape (events, methods, fallbacks) to
   `src/shared/extensionApi.ts`.
2. Implement the handler in `src/main/extensions/api/<namespace>.ts`, register it
   in `registerExtensionApis()`, and declare required permissions where relevant.
3. If the shim needs custom routing, event shaping, or native bridging, update
   `src/preload/extensionCompat.ts` or the relevant `src/main/extensions/*`
   bridge.
4. Match Chrome's semantics: callback and promise forms, event payloads, error
   behavior, and tab/window scoping. Prefer compatibility over internal
   convenience.
5. Add a focused E2E fixture under `tests/e2e/fixtures/extensions/` when
   possible.

### Write E2E tests

- Use the `test`/`expect` fixtures from `tests/e2e/fixtures.ts`. They manage a
  temporary user-data directory, downloads directory, and a local HTTP server.
- Navigate through `voyager.navigate(...)` or the chrome page; use
  `pollUntil`/Playwright expectations instead of fixed sleeps.
- Do not hardcode server ports; `tests/e2e/helpers/server.ts` assigns them.
- For extension pages, use `liveExtensionPage()` because Playwright keeps stale
  page handles after a `WebContentsView` is destroyed.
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
- The PR title and every commit follow Conventional Commits:
  `type(scope): summary`, with types such as `feat`, `fix`, `docs`, `refactor`,
  `test`, `build`, `ci`, `chore`, `perf`, `style`, `revert`.
  Husky/commitlint enforces commits locally.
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

## Security notes

- Keep `contextIsolation`, `sandbox`, and `nodeIntegration: false` on every
  renderer.
- Validate IPC senders, arguments, URLs, and file paths in the main process.
  Renderer checks are UX only.
- Extension API permission checks live in
  `src/main/extensions/api/permissions.ts`; do not bypass them for convenience.
- Native messaging is restricted to manifests that declare `nativeMessaging`
  and have an explicit grant. Keep the lifecycle/stale-callback guards intact.
- Treat extension content, web content, downloaded CRX files, and theme files as
  untrusted input.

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
- In extension code, "site access denied" means page fields are hidden, not that
  the tab does not exist.

## Where to start reading

For a typical browser change:

1. `src/shared/ipc-channels.ts` and `src/shared/types.ts`
2. `src/main/ipc/register.ts`
3. `src/preload/index.ts`
4. The relevant main subsystem under `src/main/`
5. The renderer store/component under `src/renderer/src/`

For an extension compatibility change:

1. `src/shared/extensionApi.ts`
2. `src/main/extensions/api/index.ts` and the namespace handler
3. `src/preload/extensionCompat.ts`
4. `src/main/extensions/siteAccess.ts`, `tabProjection.ts`, and `tabEvents.ts`
5. `tests/e2e/extensions.spec.ts` and `tests/e2e/fixtures/extensions/`

## Definition of done

A change is ready when it:

- Solves the stated problem without unrelated churn.
- Preserves Electron security settings and permission gating.
- Passes typecheck, lint, unit tests, build, and relevant E2E tests.
- Includes tests for user-visible behavior and Chrome-compatibility fixes.
- Has a clear Conventional Commit message and an accurate PR description.
