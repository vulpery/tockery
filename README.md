# Tockery

A fast, native time tracker for [ERPNext](https://github.com/frappe/erpnext). Start a timer, pick a project, and Tockery writes the hours into your ERPNext timesheets. No extra server, no subscription.

![Tockery tracker with a running timer, the day at a glance and recent time entries](docs/images/tracker.png)

## Features

- **Timer and manual entries** with search, suggestions from earlier work and one-click fill for gaps in your day
- **Automatic sync** into one draft timesheet per project and month, without custom fields or server scripts
- **Offline capable**: entries are stored locally and synced later
- **Shared timer**: start on your desktop, stop on your phone or in ERPNext
- **Submit timesheets** from the app, including your existing ERPNext approval workflow
- **Desktop integration**: tray menu, always-on-top mini tracker, global shortcuts for the timer and the window, and launch at login
- **English and German**, following your system language or your choice in the settings
- **Private by design**: no telemetry, no screenshots, no activity monitoring. Credentials stay in the keyring of your operating system

## Install

Download the latest version from the [releases page](https://github.com/vulpery/tockery/releases/latest).

| Platform | Download | Notes |
| --- | --- | --- |
| Windows (x64) | `Tockery_<version>_x64-setup.exe` | Not code-signed yet, so SmartScreen shows a warning |
| macOS (Apple silicon and Intel) | `Tockery_<version>_universal.dmg` | Not notarized yet, see [first start on macOS](#first-start-on-macos) |
| Android 9+ (arm64) | `Tockery_<version>_arm64.apk` | Signed. Sign-in returns through `www.vulpery.com`, see [Mobile](docs/MOBILE.md#sign-in-with-the-official-apk) |
| Linux, iOS | none yet | [Build from source](CONTRIBUTING.md#getting-started) |

### First start on macOS

macOS blocks the first start because Tockery is not notarized by Apple. Try to open Tockery once, then go to **System Settings → Privacy & Security** and choose **Open Anyway**. After an update, macOS may ask again for access to your keychain.

## Connect to ERPNext

1. Open **Settings** and enter your **ERPNext-Domain**.
2. Choose **Sign in with ERPNext** and sign in through your browser.

An administrator has to allow the sign-in once, see [ERPNext setup](docs/ERPNEXT.md). You can also use Tockery without an account and keep your entries on your device.

## Documentation

- [ERPNext setup and sync behavior](docs/ERPNEXT.md)
- [Android and iOS](docs/MOBILE.md)
- [Roadmap](docs/ROADMAP.md)
- [Contributing](CONTRIBUTING.md)
- [Security policy](SECURITY.md)
- [Changelog](CHANGELOG.md)

## License

[MIT](LICENSE). The components in `src/components/ui` are based on [shadcn/ui](https://ui.shadcn.com), see their [license](src/components/ui/LICENSE.md).

Tockery is an independent project. It is not affiliated with or endorsed by Frappe Technologies. ERPNext and Frappe are trademarks of their respective owners.
