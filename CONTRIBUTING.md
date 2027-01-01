# Contributing to Voyager

Thank you for taking the time to contribute to [Voyager](https://github.com/voyager-browser/voyager)! :tada:

If you are an AI coding agent, start with [AGENTS.md](./AGENTS.md) instead. It
covers the repository architecture, conventions, and CI gates that automated
contributors need.

This document covers:

- Guidelines for contributing to Voyager
- The stack for Voyager
- How your code will be tested

## Get started

Getting started requires a few dependencies before development. Here are the things you need:

| Engine  | (at least this) Version |
| ------- | ----------------------- |
| Node.js | 22.12.10                |
| npm     | v10                     |

## You need...

These are things you should consider learning before you start contributing to Voyager.

- [TypeScript 7](https://typescriptdocs.com/get-started/) _(the primary code language of Voyager)_
- [Electron](https://electronjs.org) _(the desktop part of Voyager)_
- [Playwright](https://playwright.dev) _(the testing suite of Voyager)_
- [electron-builder](https://electron.build) _(the part that builds Voyager)_
- [eslint](https://eslint.org) _(the code-checking tool that CI for Voyager uses)_
- [Vite](https://vite.dev/) _(the one of two frontends that Voyager uses)_
- [React](https://react.dev) _(the one of two frotends that Voyager uses)_
- [TailwindCSS](https://tailwindcss.com/) _(helps the frontends more with more stylish appearances)_

## Start contributing!

You should pick which part of Voyager you want to contribute to.

### Tests

In our GitHub Actions CI tests, your commit must:

- Not have a vulnerable package. _(This is provided by Socket Security, and is not open-source.)_
- Pass the E2E Playwright tests that you have added to your code, and pass all tests. _(which is required)_
- The PR title and all commits in that PR must follow [Conventional Commits](https://conventionalcommits.org) format.
- Your TypeScript code must compile correctly using the `tsc` command.
- Your code, as a whole, must pass `eslint`'s standards. If you have an error here, don't worry! Check the [fixing errors section](#fixing-errors).

If you are trying to change one of these tests, like the actions provided in the `.github` folder, these usually have a scope of `ci` or `build`. This is also usually the same for [test helpers](#test-helpers).

#### Test helpers

Our E2E Playwright tests have helpers to make writing tests easier, simpler, and with less code. These helpers are located in `tests/e2e/helpers` and there are two files. The two files are described in the next sections.

##### `server.ts`

`server.ts` is a file to keep the server part organized. Voyager will navigate to a temporary server on a random port with the [Voyager test helper](#voyager-ts) and run some tests. This helps, and there is a lot of `{PORT}` sections. Please do not set these to a hardcoded port like HTTP `80` or HTTPS `443`, as the tests will determine them randomly in order to not conflict with already-running processes on the system, listening on ports.

##### `voyager.ts`

`voyager.ts` is a test helper to help keep Voyager itself organized. It has multiple functions like:

- Passing along the `ElectronApplication` to the test, in case it needs it.
- Sharing the tab contents **only while running a test**.
- Sharing the user data directory and the download directory.
- Exposing APIs like closing tabs, opening tabs, and getting active tabs.

### Backend

Most of our backend code is in `src/main`, the foundation of Voyager. Some of these communicate with Electron, and some of these may have helpers. Those helpers are located in `src/shared`, which are described more in the [next section](#backend-helpers).

#### Backend helpers

Helpers or shared code is in `src/shared`. These helpers are here to make life simpler and our code shorter and more legible. Use these helpers if needed, look in the helpers, see if there's anything that could help you in your backend code.

### Frontend

We do tend to have a lot more frontend code, therefore why we have ~5 packages simply devoted to frontend code. Frontend is usually made in a stack of Vite, React, and TailwindCSS. These are in `src/preload` and `src/renderer`. Make sure to add tests when you do so!

### Building for macOS (signing)

Most contributors do not need signing credentials. For a local unsigned test
build, run:

```sh
npm run dist:mac:test
```

This builds an arm64 app directory with certificate identity discovery disabled
(`CSC_IDENTITY_AUTO_DISCOVERY=false`) and notarization turned off, so no
`.env.signing` file is required. That flag alone does not prevent signing when
explicit credentials are inherited: `CSC_LINK`, `CSC_KEY_PASSWORD`, and
`CSC_NAME` (which can select a matching identity from your keychain) must also
be unset. For a reliably unsigned test build, run:

```sh
env -u CSC_LINK -u CSC_KEY_PASSWORD -u CSC_NAME npm run dist:mac:test
```

You only need `.env.signing` when producing a signed macOS build locally with:

```sh
npm run dist:mac
```

That script loads `.env.signing` automatically when the file exists (via Node's `--env-file-if-exists` flag) and passes the values to electron-builder. To set it up, copy [`.env.signing.example`](./.env.signing.example) to `.env.signing` and fill in:

- `CSC_LINK` — the base64-encoded `.p12` signing certificate, on a single line
  with no surrounding quotes. electron-builder imports it into a temporary
  keychain, which avoids the interactive keychain prompt during local builds.
- `CSC_KEY_PASSWORD` — the password for that `.p12` certificate.

For maintainers, these values correspond to the repository's GitHub Actions secrets (`APPLE_CERTIFICATE` and `APPLE_CERTIFICATE_PASSWORD`), so they can sign with the repository's certificate. Anyone else with a valid signing certificate of their own can supply it locally through the same variables. Never commit `.env.signing` or share its values; the file is gitignored.

Notarization is currently disabled (`build.mac.notarize` is `false` in `package.json`), so the `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, and `APPLE_TEAM_ID` values listed in `.env.signing.example` have no effect yet. They are documented there for when notarization is re-enabled.

If you want to notarize your app, make sure you have a paid Apple Developer account, set `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, and `APPLE_TEAM_ID` in `.env.signing` before enabling notarization (otherwise `npm run dist:mac` invokes electron-builder's notarization step without the credentials it needs and the build fails), and then set `build.mac.notarize` to `true` in `package.json`.

## Some ground rules

- If your code is frontend (and sometimes backend), try to add Playwright tests.
- Make sure your code passes using ESLint.
- Run tests locally, see if something is broken, and if it is, then yes. A test failing may be only devoted to the CI runner, it runs on Linux.

## Translations

Voyager's UI strings are localized through [Weblate](https://weblate.org/).

- Source strings live in `src/shared/i18n/locales/en.json` (English, `en`).
- Translation files live in `src/shared/i18n/locales/<locale>.json` (for example `es.json`, `fr.json`, `zh-CN.json`, `zh-TW.json`).
- When adding a new user-visible string, add a key to `en.json` and use the i18n helper (`t('key')`) instead of hardcoding text. Keep keys stable and descriptive.
- To add a new language later: request it in Weblate, add the locale to `src/shared/i18n/types.ts` (`SUPPORTED_LOCALES` + `LOCALE_LABELS`), and add the corresponding `src/shared/i18n/locales/<locale>.json` file.

Weblate project setup (maintainers): create a Weblate project/component for this repository (Weblate Libre hosting is free for free software) with file mask `src/shared/i18n/locales/*.json`, monolingual base language file `src/shared/i18n/locales/en.json`, and JSON file format. Configure language aliases `zh-CN:zh_Hans` and `zh-TW:zh_Hant` so the Chinese file names map to Weblate's standard language codes, then update the README widget URLs with the real Weblate project slug.

## Fixing errors

ESLint's fix command and Prettier could optimize your code and fix it for you.

### ESLint errors

Run ESLint's fix command, wrapped up in our project as a script command and a developer dependency: `npm run lint:fix`

### Prettify your code

Prettify your code with Prettier, wrapped up in our project as a script command and a developer dependency: `npm run format`

## That's it!

Happy coding, and thank you for contributing to Voyager!
