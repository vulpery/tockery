# Tockery für Android und iOS

Die mobilen Apps verwenden denselben Tracker, dieselben Zeiteinträge und dieselbe ERPNext-Synchronisation wie die Desktop-App. Die Navigation sitzt auf kleinen Bildschirmen unten. Der geräteübergreifende Timer wird beim Wechsel in den Vordergrund neu abgefragt. Für den laufenden Timer ist kein Hintergrunddienst nötig.

## Timer-Benachrichtigung (Android)

Solange ein Timer läuft, zeigt Android eine dauerhafte, lautlose Benachrichtigung. Sie enthält Beschreibung, Projekt, Tätigkeit, Aufgabe und Startzeit. Die Laufzeit zählt Android selbst weiter, auch wenn Tockery im Hintergrund oder geschlossen ist. Ein Tippen öffnet die App. Beim ersten Timerstart fragt Android ab Version 13 nach der Erlaubnis für Benachrichtigungen. Auf dem Sperrbildschirm blendet Android Projektdetails gemäß den Systemeinstellungen aus. Wird ein gemeinsamer Timer auf einem anderen Gerät gestoppt, verschwindet die Benachrichtigung erst, wenn Tockery den Timer wieder abfragt. Der native Teil liegt als lokales Tauri-Plugin in `src-tauri/plugins/timer-notification`.

## Mobile Browser-Anmeldung

Für Android App Links und iOS Universal Links wird ein öffentlich erreichbarer HTTPS-Hostname benötigt, den ihr verwaltet. Der Pfad für beide Apps ist `/oauth/callback`. Setzt denselben Hostnamen für `init`, `dev` und `build`. Der Desktop-Build behält seinen lokalen OAuth-Rücksprung.

Auf diesem Host müssen die Verknüpfungsdateien direkt über HTTPS erreichbar sein:

- Android: `/.well-known/assetlinks.json` mit Paketname `com.vulpery.tockery` und den SHA-256-Fingerabdrücken der Zertifikate, mit denen die installierte App tatsächlich signiert ist. Für Play App Signing ist das das App-Signing-Zertifikat von Google Play. [Android App Links verifizieren](https://developer.android.com/training/app-links/verify-android-applinks)
- iOS: `/.well-known/apple-app-site-association` mit eurer Apple-Team-ID und Bundle-ID `com.vulpery.tockery`. Die Assoziation auf `/oauth/callback` begrenzen. Die App muss mit einem Profil signiert sein, das **Associated Domains** erlaubt. [Apple Associated Domains](https://developer.apple.com/documentation/xcode/supporting-associated-domains)

Die Callback-Seite kann beim Aufruf ohne installierte App einen neutralen Hinweis anzeigen. Der Pfad erhält Anmeldecodes in der URL. Keine Drittanbieter-Skripte oder Weiterleitungen einbinden und Query-Parameter auf diesem Pfad aus Zugriffslogs heraushalten. Die App akzeptiert ausschließlich den konfigurierten Rücksprung mit passendem Anmeldestatus und tauscht den Code mit PKCE ein.

Die Anmeldung benötigt weiterhin nur die ERPNext-Domain. Bei automatischer Registrierung gibt die App ihren HTTPS-Rücksprung an ERPNext weiter. Für Firmen-Builds ohne dynamische Registrierung einmalig einen öffentlichen ERPNext-OAuth-Client mit dem mobilen HTTPS-Rücksprung registrieren. Die App verwendet dann `TOCKERY_ERPNEXT_URL` und `TOCKERY_MOBILE_OAUTH_CLIENT_ID` beim Build. Desktop- und Mobile-Client-ID können verschieden sein. Android speichert Tokens über den Android Keystore, iOS in der Keychain.

## Build und Test

Android benötigt JDK, Android SDK/NDK und einen Android-Emulator oder ein Gerät für den Laufzeittest. iOS benötigt macOS und Xcode. Die generierten nativen Projektordner bleiben lokal; sie werden über `init` reproduziert. [Tauri-Systemvoraussetzungen](https://v2.tauri.app/start/prerequisites/)

```sh
pnpm install
export TOCKERY_MOBILE_LOGIN_HOST=login.example.com  # eigenen HTTPS-Hostname einsetzen

pnpm mobile android init
pnpm mobile android dev
pnpm mobile android build

# Auf macOS mit Xcode und iOS-Signierung
pnpm mobile ios init
pnpm mobile ios dev
pnpm mobile ios build
```

`pnpm mobile` erzeugt die App-Icons bei jedem Aufruf aus `src-tauri/icons/source/mobile-icons.json` und kopiert sie in das native Projekt. Direkte Aufrufe von `tauri android init` oder `tauri ios init` verwenden dagegen das Tauri-Standardlogo.

Android benötigt mindestens API 28 und eine aktuelle Android System WebView. Für iOS ist die Mindestversion 17.5. Vor der internen Freigabe auf einem echten Android- und iOS-Gerät prüfen: Anmeldung im Browser, Rücksprung zur App, Token-Erneuerung nach Neustart und einen Timer auf einem zweiten Gerät starten oder stoppen. Die App-Link-Domain, Signierung und Verteilung sind pro Organisation einzurichten.

Der Release-Workflow hängt an jedes GitHub-Release eine signierte APK für arm64-Geräte mit dem Login-Host `www.vulpery.com`. Er benötigt die Secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASS` und `ANDROID_KEYALIAS_NAME`. Vor dem Build prüft er, ob der Schlüssel zum Fingerabdruck in `https://www.vulpery.com/.well-known/assetlinks.json` passt. Der `versionCode` wird aus der Version berechnet, damit jede Beta und das folgende stabile Release als Update installierbar sind.

Der GitHub-Workflow **Mobile builds** prüft native Test-Builds mit einer Platzhalter-Domain. Für einen installierbaren Login-Build den eigenen Hostnamen und die oben beschriebene Signierung verwenden.
