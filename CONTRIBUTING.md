# Contributing to Tockery

Bug reports, ideas and pull requests are welcome, in English or German. For larger changes, please open an issue first so we can agree on the direction. Report security problems privately, see the [security policy](SECURITY.md).

## Getting started

You need Node.js 24, pnpm, Rust and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/). On Linux, signing in also needs a Secret Service such as GNOME Keyring.

```sh
pnpm install
pnpm tauri dev
```

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Browser preview without ERPNext sign-in |
| `pnpm build` | Type check and frontend build |
| `pnpm tauri build` | Desktop installer |
| `pnpm mobile` | Android and iOS, see [Mobile](docs/MOBILE.md) |

The UI uses React, [shadcn/ui](https://ui.shadcn.com) and [Tailwind CSS](https://tailwindcss.com). The native part in `src-tauri` handles sign-in, the keyring, requests to ERPNext and the desktop integration.

## Texts and languages

German texts in the code are the keys. Wrap them in `t('…')` and add the English text to `src/en.ts`. Errors stay German where they are thrown and are translated when they are shown. A unit test fails if an English text is missing.

## Tests

```sh
pnpm test
pnpm exec playwright install chromium --only-shell
pnpm test:e2e
cargo test --manifest-path src-tauri/Cargo.toml
```

The sync tests run against a local imitation of ERPNext, so you do not need an instance.

## Pull requests

1. Branch off `develop` and open the pull request against `develop`.
2. Name the branch `<type>/<issue>-<Title>`, for example `feature/42-Toggle-The-Timer`. Types are `feature`, `bugfix`, `hotfix` and `chore`.
3. Title the pull request `<type>: #<issue> <Title>`, for example `feat: #42 Toggle The Timer`. It becomes the commit message and decides the release.
4. Add tests where they make sense, and a screenshot for visible changes.

| Type in the title | Release |
| --- | --- |
| `feat` | Minor |
| `fix`, `hotfix`, `perf` | Patch |
| Breaking change, such as `feat!` | Major |
| `chore` and others | None |

Never use real customer, project or employee data in tests, screenshots or issues.

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE).

## Releases

This part is for maintainers. Every push to `develop` or `main` runs [semantic-release](https://semantic-release.gitbook.io/):

- `develop` publishes betas, such as `0.2.0-beta.1`.
- `main` publishes stable versions, such as `0.2.0`, and is merged back into `develop` automatically.

For a stable release, merge `develop` into `main` through a pull request. The workflow updates all version numbers and `CHANGELOG.md`, creates the GitHub release and attaches the Windows installer, the macOS disk image and the Android APK. Do not change versions by hand. If the job **Merge main into develop** fails on a conflict, merge `main` into `develop` manually.
