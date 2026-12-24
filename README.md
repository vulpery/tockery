# Tockery

Tockery ist die Desktop-Zeiterfassung für den Vulpery-Workflow mit ERPNext. Der [Funktionskatalog](docs/FUNKTIONSKATALOG.md) enthält den vollständigen Umfang von P0 bis P2.

## Lokal starten

Vorausgesetzt sind Node.js, pnpm, Rust und die [Tauri-Systemabhängigkeiten](https://v2.tauri.app/start/prerequisites/). Unter Linux benötigt die ERPNext-Anmeldung zusätzlich einen verfügbaren Secret Service, etwa GNOME Keyring.

```sh
pnpm install
pnpm tauri dev
```

`pnpm dev` startet die lokale Browser-Vorschau ohne ERPNext-Anmeldung. Der Frontend-Build läuft mit `pnpm build`, der Desktop-Build mit `pnpm tauri build`. Die UI nutzt React, [shadcn/ui](https://ui.shadcn.com/docs/installation/vite) und [Tailwind CSS](https://tailwindcss.com/docs/installation/using-vite). Die UI-Komponenten liegen in `src/components/ui`.

## ERPNext verbinden

In **Einstellungen** die ERPNext-Domain, API-Key und API-Secret des eigenen Benutzers hinterlegen. Das Secret wird im Betriebssystem-Keyring gespeichert. Die ERPNext-Systemzeitzone lässt sich in den Einstellungen separat einstellen.

ERPNext erfordert genau einen aktiven und lesbaren Employee mit passender Benutzerzuordnung sowie Zugriff auf Project, Activity Type und Timesheet.

Tockery synchronisiert automatisch nach Änderungen, beim Start und in regelmäßigen Abständen. Ein neuer Eintrag ergibt einen Timesheet-Entwurf mit einer Zeitzeile. Die App lädt zugängliche Zeiten des Mitarbeiters aus den letzten 90 Tagen und aktualisiert bereits bekannte Timesheets. Bearbeiten und Löschen sind auf eigene Entwürfe begrenzt. ERPNext prüft die Berechtigungen und führt den Freigabeworkflow aus.

Die App übernimmt die ERPNext-Vorgaben für Abrechenbarkeit. Im ERPNext-Standard sind neue Zeitzeilen standardmäßig nicht abrechenbar. Abrechenbare Zeiten können in ERPNext markiert werden oder durch bestehende serverseitige Regeln gesetzt werden. ERPNext ermittelt die Abrechnungs- und Kostensätze. [ERPNext-Zeitzeile](https://github.com/frappe/erpnext/blob/version-15/erpnext/projects/doctype/timesheet_detail/timesheet_detail.json)

Bei einer unterbrochenen Anlage sucht Tockery beim nächsten Sync nach der gespeicherten Tockery-ID im Timesheet-Feld `note`. Falls der Serverstand unklar bleibt, zeigt Tockery den lokalen Eintrag als **Unklar**. Beim Bearbeiten prüft ERPNext zusätzlich den Änderungszeitpunkt. Für das Löschen eines ganzen Timesheets prüft Tockery den Änderungszeitpunkt unmittelbar vor dem Löschen. Zwischen beiden Aufrufen kann ERPNext den Entwurf ändern, da der Standard-DELETE keinen bedingten Löschaufruf anbietet. [Frappe REST-API](https://docs.frappe.io/framework/user/en/api/rest)

## Prüfung

```sh
pnpm test
pnpm exec playwright install chromium --only-shell
pnpm test:e2e
cargo test --manifest-path src-tauri/Cargo.toml
```

Die automatisierten Sync-Tests nutzen eine lokale ERPNext-Nachbildung. Vor dem produktiven Einsatz ist ein Probelauf mit einem Test-Timesheet auf der Vulpery-Instanz nötig, um deren Berechtigungen, Zeitzone und Workflow zu prüfen.
