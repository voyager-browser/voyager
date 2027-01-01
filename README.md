<h1 align="center">
  <img src="build/icon.svg" height="128" width="128"></img><br>
  Voyager
</h1>

[![Open Source Helpers](https://www.codetriage.com/voyager-browser/voyager/badges/users.svg)](https://www.codetriage.com/voyager-browser/voyager)
[![License: GPL 3.0 or later](https://img.shields.io/github/license/voyager-browser/voyager)](https://spdx.org/licenses/GPL-3.0-or-later.html)
![Star the repository!](https://img.shields.io/github/stars/voyager-browser/voyager)

---


<p align="center">
  :star: <b>Please star the repository</b> if you found it helpful or like Voyager! :star:
</p>

---

A modern, pretty web browser built with Electron.

> [!IMPORTANT]
> Not to be confused with the [Voyager agent](https://voyager.nagi.fun/), [the AmigaOS browser](https://zapek.com/software/voyager/), nor the ["Voyager AI-Swift Browser"](https://voyagerprivatebrowser.com/).

> [!WARNING]
> This project is mostly vibe-coded and is just in an experimental nature, for now. Most of the code is written by AI and reviewed by a human.

## Stack

| Layer      | Technology                                            |
| ---------- | ----------------------------------------------------- |
| Framing    | Electron 45, `BaseWindow` + `WebContentsView` per tab |
| Chrome UI  | React 19, TypeScript, Tailwind CSS, Zustand           |
| Build tool | electron-vite 5 (Vite 7)                              |
| Quality    | ESLint, Prettier, husky + commitlint hooks            |

## Getting started in development

Read [CONTRIBUTING.md](./CONTRIBUTING.md) to get started contributing to Voyager!

## Performance

This is a table of how Voyager performs on a MDN page:

| Resource                      | Amount    |
| ----------------------------- | --------- |
| Memory                        | 265.5 MB  |
| CPU                           | ~0.6%     |
| Disk (write, after 5 minutes) | 14.2 MB   |
| Disk (read, after 5 minutes)  | 957.55 MB |
