# Tockery for Android and iOS

The mobile apps use the same tracker, entries and ERPNext sync as the desktop app. The shared timer is refreshed when the app returns to the foreground, so no background service is needed.

## Timer notification (Android)

While a timer runs, Android shows a permanent, silent notification with description, project, activity, task and start time. Android counts the duration itself, even when Tockery is closed. Tapping it opens the app. From Android 13, the system asks for permission on the first timer start. Project details on the lock screen follow the system settings.

If a shared timer is stopped on another device, the notification disappears once Tockery refreshes the timer. The native part is a local Tauri plugin in `src-tauri/plugins/timer-notification`.

## Sign-in with the official APK

Android App Links and iOS Universal Links need a public HTTPS host. The APK on the releases page uses `www.vulpery.com`, which is operated by Vulpery. After you sign in, your ERPNext redirects the browser to `https://www.vulpery.com/oauth/callback` and Android opens Tockery instead of the page.

If Android does not open the app, for example because the link could not be verified, the browser loads that page and the one-time sign-in code reaches the web server in the URL. The code cannot be redeemed without the PKCE verifier, which never leaves the app. Your password and tokens are not sent to this host.

To avoid this dependency, build the app with your own host.

## Use your own host

The path for both apps is `/oauth/callback`. Use the same host for `init`, `dev` and `build`. These files have to be available directly over HTTPS:

- **Android:** `/.well-known/assetlinks.json` with your package name and the SHA-256 fingerprints of the certificates that sign the installed app. With Play App Signing, this is the app signing certificate of Google Play. See [Verify Android App Links](https://developer.android.com/training/app-links/verify-android-applinks).
- **iOS:** `/.well-known/apple-app-site-association` with your Apple team ID and bundle ID, limited to `/oauth/callback`. The app has to be signed with a profile that allows **Associated Domains**. See [Associated Domains](https://developer.apple.com/documentation/xcode/supporting-associated-domains).

The package name and bundle ID of this repository are `com.vulpery.tockery`. Change `identifier` in `src-tauri/tauri.conf.json` if you distribute your own app.

The callback page can show a neutral hint when the app is not installed. The path receives sign-in codes in the URL, so do not include third-party scripts or redirects and keep query parameters out of the access logs. The app only accepts the configured redirect with a matching state and redeems the code with PKCE.

With dynamic registration, the app passes its HTTPS redirect to ERPNext. Without it, register a public ERPNext OAuth client with the mobile redirect once and build with `TOCKERY_ERPNEXT_URL` and `TOCKERY_MOBILE_OAUTH_CLIENT_ID`. Desktop and mobile client IDs can differ. Tokens are stored through the Android Keystore or the iOS Keychain.

## Build and test

Android needs a JDK, the Android SDK and NDK, and an emulator or device with API 28 or later and a current Android System WebView. iOS needs macOS, Xcode and iOS 17.5 or later. See the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/). The generated native projects stay local and are recreated by `init`.

```sh
pnpm install
export TOCKERY_MOBILE_LOGIN_HOST=login.example.com  # your own HTTPS host

pnpm mobile android init
pnpm mobile android dev
pnpm mobile android build

# On macOS with Xcode and iOS signing
pnpm mobile ios init
pnpm mobile ios dev
pnpm mobile ios build
```

`pnpm mobile` generates the app icons from `src-tauri/icons/source/mobile-icons.json` on every call. Calling `tauri android init` or `tauri ios init` directly uses the default Tauri logo instead.

Before distributing a build, check these on real devices: browser sign-in, return to the app, token renewal after a restart, and starting or stopping a timer from a second device.

## CI and releases

**Mobile builds** checks native test builds with a placeholder host. These builds cannot sign in.

The release workflow attaches a signed arm64 APK to every GitHub release. It needs the secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASS` and `ANDROID_KEYALIAS_NAME`, and checks that the key matches the certificate fingerprint pinned in the workflow. That fingerprint also has to be listed in `assetlinks.json`. The `versionCode` is derived from the version, so every beta and the following stable release install as updates.
