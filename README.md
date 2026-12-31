# Tockery

Tockery ist die Desktop-Zeiterfassung für den Vulpery-Workflow mit ERPNext. Der [Funktionskatalog](docs/FUNKTIONSKATALOG.md) enthält den vollständigen Umfang von P0 bis P2.

## Lokal starten

Vorausgesetzt sind Node.js, pnpm, Rust und die [Tauri-Systemabhängigkeiten](https://v2.tauri.app/start/prerequisites/). Unter Linux benötigt die ERPNext-Anmeldung zusätzlich einen verfügbaren Secret Service, etwa GNOME Keyring.

```sh
pnpm install
pnpm tauri dev
```

`pnpm dev` startet die lokale Browser-Vorschau ohne ERPNext-Anmeldung. Der Frontend-Build läuft mit `pnpm build`, der Desktop-Build mit `pnpm tauri build`. Die UI nutzt React, [shadcn/ui](https://ui.shadcn.com/docs/installation/vite) und [Tailwind CSS](https://tailwindcss.com/docs/installation/using-vite). Die UI-Komponenten liegen in `src/components/ui`.

## Android und iOS

Die [Mobile-Anleitung](docs/MOBILE.md) beschreibt App-Links, OAuth und die mobilen Builds.

## ERPNext verbinden

Unter **Einstellungen** die **ERPNext-Domain** eingeben und **Mit ERPNext anmelden** wählen. Im Standardbrowser erscheint die ERPNext-Anmeldeseite mit dem dort eingerichteten SSO-Anbieter. Tockery speichert die Sitzung im Betriebssystem-Keyring und verwendet die Anmeldung für den eigenen ERPNext-Benutzer. Die ERPNext-Systemzeitzone lässt sich in den Einstellungen separat einstellen.

Für die Administration gibt es zwei Möglichkeiten, die Domain-Anmeldung bereitzustellen.

- **Dynamische Registrierung:** In ERPNext unter **OAuth Settings** die Option **Enable Dynamic Client Registration** aktivieren, sofern die eingesetzte Frappe-Version öffentliche Desktop-Clients mit Loopback-Rücksprung unterstützt. Tockery registriert sich beim ersten Anmelden automatisch und speichert die öffentliche Client-ID für diese Domain. [Frappe OAuth2](https://docs.frappe.io/framework/oauth2)
- **Firmen-Build mit festem Client:** Einen öffentlichen **OAuth Client** mit Grant Type **Authorization Code**, Response Type **Code** und Scope **all** anlegen. Als **Redirect URI** und **Default Redirect URI** exakt `http://127.0.0.1:49167/oauth/callback` eintragen. Den Build mit `TOCKERY_ERPNEXT_URL=https://erp.example.com TOCKERY_OAUTH_CLIENT_ID=oeffentliche-client-id` konfigurieren, zum Beispiel vor `pnpm tauri build`. Die Vorgabe gilt ausschließlich für diese Domain. [Frappe OAuth 2](https://docs.frappe.io/framework/user/en/guides/integration/rest_api/oauth-2)

Der lokale Port 49167 muss während der Browser-Anmeldung frei sein. ERPNext erfordert genau einen aktiven und lesbaren Employee mit passender Benutzerzuordnung sowie Zugriff auf Project, Activity Type und Timesheet. Bestehende API-Key-Verbindungen funktionieren weiter. Um sie umzustellen, die Verbindung trennen und mit demselben Benutzer im Browser anmelden. Lokal erfasste Zeiten und serverbezogene Zeiten bleiben in getrennten Arbeitsbereichen.

Im Tracker und beim Nachtragen kannst du bei verbundenem ERPNext unter **Aufgabe** eine lesbare Aufgabe des gewählten Projekts verknüpfen. Dafür benötigt der ERPNext-Benutzer Zugriff auf Task. Die Angabe ist optional. [ERPNext-Timesheets](https://docs.frappe.io/erpnext/timesheets)

Tockery synchronisiert automatisch nach Änderungen, beim Start und in regelmäßigen Abständen. Neue Einträge landen in einem Timesheet-Entwurf pro Projekt, Monat und Person, siehe [Monats-Timesheets](#monats-timesheets). Die App lädt zugängliche Zeiten des Mitarbeiters aus den letzten 90 Tagen und aktualisiert bereits bekannte Timesheets. Bearbeiten und Löschen sind auf eigene Entwürfe begrenzt. ERPNext prüft die Berechtigungen und führt den Freigabeworkflow aus.

Die App übernimmt die ERPNext-Vorgaben für Abrechenbarkeit. Im ERPNext-Standard sind neue Zeitzeilen standardmäßig nicht abrechenbar. Abrechenbare Zeiten können in ERPNext markiert werden oder durch bestehende serverseitige Regeln gesetzt werden. ERPNext ermittelt die Abrechnungs- und Kostensätze. [ERPNext-Zeitzeile](https://github.com/frappe/erpnext/blob/version-15/erpnext/projects/doctype/timesheet_detail/timesheet_detail.json)

Bei einer unterbrochenen Anlage sucht Tockery beim nächsten Sync nach einer eigenen Zeitzeile mit gleichem Beginn, Ende, Projekt und gleicher Tätigkeit. Falls der Serverstand unklar bleibt, zeigt Tockery den lokalen Eintrag als **Unklar**. Beim Bearbeiten prüft ERPNext zusätzlich den Änderungszeitpunkt. Für das Löschen eines ganzen Timesheets prüft Tockery den Änderungszeitpunkt unmittelbar vor dem Löschen. Zwischen beiden Aufrufen kann ERPNext den Entwurf ändern, da der Standard-DELETE keinen bedingten Löschaufruf anbietet. [Frappe REST-API](https://docs.frappe.io/framework/user/en/api/rest)

## Desktop-Funktionen

Das Tray-Menü zeigt den laufenden Timer und startet die letzten Tätigkeiten direkt. Der **Mini-Tracker** ist ein kleines Fenster über allen anderen, das sich in der Seitenleiste und im Tray ein- und ausblenden lässt. Unter **Einstellungen → Desktop** lassen sich systemweite Tastenkürzel festlegen, eines zum Starten und Stoppen und eines zum Ein- und Ausblenden von Tockery. Dort lässt sich auch der Autostart einschalten, Tockery startet dann im Tray. Unter Linux mit Wayland lassen viele Desktops systemweite Kürzel nicht zu.

## Prüfung

```sh
pnpm test
pnpm exec playwright install chromium --only-shell
pnpm test:e2e
cargo test --manifest-path src-tauri/Cargo.toml
```

Die automatisierten Sync-Tests nutzen eine lokale ERPNext-Nachbildung. Vor dem produktiven Einsatz ist ein Probelauf mit einem Test-Timesheet auf der Vulpery-Instanz nötig, um deren Berechtigungen, Zeitzone und Workflow zu prüfen.

## Releases

Features entstehen auf eigenen Branches und kommen per Pull Request nach `develop`. Für ein stabiles Release wird `develop` per Pull Request nach `main` gemergt. Jeder Push auf einen der beiden Branches startet [semantic-release](https://semantic-release.gitbook.io/):

- `develop` veröffentlicht Betas, etwa `0.2.0-beta.1`
- `main` veröffentlicht stabile Versionen, etwa `0.2.0`, und wird danach automatisch nach `develop` zurückgeführt

Ausgewertet wird der PR-Titel, der beim Merge zur Commit-Nachricht wird.

| Typ im PR-Titel | Release |
| --- | --- |
| `feat` | Minor |
| `fix`, `hotfix`, `perf` | Patch |
| Breaking Change, etwa `feat!` | Major |
| `chore` und andere | keins |

Der Workflow hebt die Version in allen Projektdateien an, ergänzt `CHANGELOG.md`, legt das GitHub-Release an und hängt den unsignierten Windows-Installer sowie die signierte Android-APK (arm64) an. Versionen nicht von Hand ändern. Scheitert der Job **Merge main into develop** an einem Konflikt, etwa nach einem Hotfix auf `main`, muss `main` von Hand nach `develop` gemergt werden.

## Monats-Timesheets

Tockery kommt mit den Standardfeldern von ERPNext aus. Custom Fields und Server Scripts sind nicht nötig. Der Monatsentwurf trägt im Feld `note` eine Kennung wie `TockeryMonth:2026-12|PROJ-0001`. Bleibt sie stehen, darf das Feld weiteren Text enthalten. Es gilt:

- Der Monat richtet sich nach dem Beginn des Eintrags in der ERPNext-Zeitzone.
- Einträge ohne Projekt kommen in ein eigenes Monats-Timesheet.
- Nach dem Einreichen kommen Nachträge in ein Ergänzungs-Timesheet.
- Bei geändertem Projekt oder Monat zieht die Zeitzeile um. Tockery entfernt sie zuerst im alten Timesheet und behält die Daten lokal, bis die neue Zeile bestätigt ist.
- Bestehende Einzel-Timesheets bleiben unverändert.
- Legen zwei Geräte gleichzeitig den ersten Eintrag eines Monats an, können zwei Entwürfe entstehen. Danach nutzen alle Geräte denselben weiter.
- Die Überlappungsprüfung für Mitarbeiter in ERPNext sollte aktiv bleiben. Sie macht Zeitzeilen eindeutig und verhindert doppelte Übertragungen.
- Ein beendeter gemeinsamer Timer zieht beim nächsten Sync in das Monats-Timesheet um. Fehlt die Löschberechtigung für Timesheets, bleibt er in seinem eigenen.

### Einreichen

Unter **Timesheet** zeigt Tockery die eigenen Zeiten eines Projekts pro Monat und reicht das Timesheet nach Bestätigung ein. Voraussetzung ist, dass alle Einträge des Monats abgeglichen sind und kein Timer darin läuft. Hat das Timesheet seit dem letzten Abgleich einen anderen Stand, bricht Tockery ab.

Mit aktivem ERPNext-Workflow bietet Tockery die dort erlaubten Aktionen an, sonst reicht es das Timesheet direkt ein. Dafür braucht der ERPNext-Benutzer das Recht **Submit** auf Timesheet. Wartet ein Entwurf auf die Freigabe, sind seine Einträge schreibgeschützt und neue Zeiten kommen in ein Ergänzungs-Timesheet. Tockery liest den Workflow-Status aus dem Standardfeld `workflow_state`.

## Gemeinsamer ERPNext-Timer

Tockery kann einen laufenden Timer als offene Timesheet-Zeile speichern. Andere angemeldete Geräte lesen den gleichen Entwurf beim Öffnen, bei Rückkehr zur App und etwa alle 15 Sekunden. Du kannst dieselbe Zeile in Tockery oder im ERPNext-Formular über **Resume Timer → Complete** beenden. Beschreibung, Projekt, Tätigkeit, Aufgabe und Laufzeit lassen sich währenddessen auf jedem Gerät ändern. Beim Verwerfen löscht Tockery den Entwurf in ERPNext, dafür braucht der Benutzer das Recht **Delete** auf Timesheet. Starten, Ändern, Stoppen und Verwerfen erfordern eine Online-Verbindung.

Auf den Geräten unter **Einstellungen → Laufenden Timer auf anderen Geräten anzeigen** aktivieren. Bereits laufende lokale Timer werden zuerst lokal abgeschlossen. In ERPNext ist keine Einrichtung nötig.

Starten zwei Geräte fast gleichzeitig, behält Tockery beim nächsten Abgleich den früheren Timer und verwirft den anderen. Liegen die Starts mehr als zwei Minuten auseinander, verwirft Tockery nichts und bittet um Klärung in ERPNext.

Das Feld `custom_tockery_running_user` und der Server Script aus früheren Versionen werden nicht mehr gebraucht und können entfernt werden, sobald alle Geräte aktualisiert sind.

Unabhängig in ERPNext begonnene Timer werden weiterhin nach den Regeln eurer ERPNext-Instanz verwaltet.
