Für **Tockery** würde ich den Funktionsumfang ganz gezielt auf unseren Workflow bei Vulpery zuschneiden. ERPNext bleibt das führende System, Tockery macht ausschließlich die Zeiterfassung angenehmer.

## **P0 – MVP**

| Feature                   | Beschreibung                                              |
| ------------------------- | --------------------------------------------------------- |
| ERPNext-Verbindung        | Frei konfigurierbare Server-URL und Authentifizierung     |
| Mitarbeiterzuordnung      | Automatische Erkennung des angemeldeten Mitarbeiters      |
| Projektverwaltung         | Aktive, zugängliche Projekte aus ERPNext laden            |
| Projektauswahl            | Durchsuchbares Dropdown mit zuletzt verwendeten Projekten |
| Tätigkeitstypen           | Auswahl der in ERPNext hinterlegten Activity Types        |
| Beschreibung              | Freitext zur erbrachten Leistung                          |
| Start/Stop-Timer          | Zeiterfassung mit einem Klick                             |
| Timer-Persistenz          | Laufende Timer über App-Neustarts hinweg erhalten         |
| Manuelle Zeiterfassung    | Vergangene Arbeitszeiten nachtragen                       |
| Zeiteinträge bearbeiten   | Projekt, Tätigkeit, Beschreibung und Zeitraum korrigieren |
| Zeiteinträge löschen      | Entfernen eigener, noch bearbeitbarer Einträge            |
| Timer fortsetzen          | Frühere Tätigkeit erneut starten                          |
| Tagesübersicht            | Alle Einträge und Gesamtarbeitszeit des Tages             |
| Timesheet-Synchronisation | Automatisches Speichern in ERPNext                        |
| System-Tray               | App minimieren und Timer schnell bedienen                 |
| Sichere Authentifizierung | Zugangsdaten im Betriebssystem-Keyring speichern          |

## **P1 – Alltagstauglichkeit**

| Feature                      | Beschreibung                                                         |
| ---------------------------- | -------------------------------------------------------------------- |
| Wochenübersicht              | Arbeitszeiten nach Tagen und Projekten                               |
| Projektfavoriten             | Häufig verwendete Projekte anpinnen                                  |
| Aufgabenintegration          | Optional ERPNext Tasks auswählen                                     |
| Globale Tastenkürzel         | Timer starten und stoppen, ohne die App zu öffnen                    |
| Idle Detection               | Bei längerer Inaktivität nachfragen, ob die Zeit erfasst werden soll |
| Offline-Modus                | Zeiten ohne Internetverbindung erfassen                              |
| Automatische Synchronisation | Ausstehende Einträge nach Verbindungsaufbau übertragen               |
| Autostart                    | Tockery beim Systemstart öffnen                                      |
| Dark/Light Mode              | Automatisch anhand der Systemeinstellungen                           |
| Benachrichtigungen           | Vergessene oder ungewöhnlich lange Timer erkennen                    |
| Mini-Tracker                 | Kompaktes, optional dauerhaft sichtbares Timer-Fenster               |
| Freigabestatus               | Entwurf, eingereicht und freigegeben anzeigen                        |
| Timesheet einreichen         | Bestehenden Freigabeworkflow auslösen                                |
| Automatische Updates         | Neue Versionen direkt installieren                                   |
| Lokalisierung                | Englisch und Deutsch                                                 |

## **P2 – Erweiterte Funktionen**

- Kalenderansicht der Zeiteinträge.
- Auswertung nach Kunden, Projekten und Tätigkeiten.
- Soll-/Ist-Arbeitszeit pro Woche.
- Mehrere ERPNext-Instanzen.
- OAuth-Authentifizierung.
- CSV-Export.
- Kalenderintegration.
- Optionaler Pomodoro-Timer.
- Mobile App für Android und iOS.

## **Spezifische ERPNext-Anforderungen für Vulpery**

Besonders wichtig, damit unsere bestehenden Prozesse unverändert funktionieren:

| Anforderung               | Umsetzung                                                                     |
| ------------------------- | ----------------------------------------------------------------------------- |
| Mitarbeiterberechtigungen | Ausschließlich Daten entsprechend der ERPNext-Benutzerrechte                  |
| Freigabeworkflow          | Bestehende Timesheet-Workflows respektieren                                   |
| Abrechnungssätze          | Ausschließlich serverseitig durch ERPNext bestimmen                           |
| Interne Projekte          | Nicht abrechenbare Zeiten korrekt erfassen                                    |
| Externe Projekte          | Abrechenbarkeit entsprechend ERPNext-Konfiguration                            |
| Mitarbeiterkosten         | Keine zusätzlichen HR-Berechtigungen notwendig                                |
| Datenkonsistenz           | Doppelte Zeiteinträge bei Synchronisation verhindern                          |
| Konfliktbehandlung        | Externe Änderungen in ERPNext nicht unbeabsichtigt überschreiben              |
| Datenschutz               | Keine Screenshots, Tastaturüberwachung oder versteckte Mitarbeiterüberwachung |

## **Vorgesehene Ansichten**

**Tracker**

Start, Stop, Projekt- und Tätigkeitsauswahl.

**Time Entries**

Vergangene Zeiten ansehen, bearbeiten und fortsetzen.

**Reports**

Tages- und Wochenstatistik nach Projekten.

**Settings**

ERPNext-Verbindung, Darstellung und App-Verhalten.

## **Was wir bewusst nicht bauen**

- Eigene Kundenverwaltung
- Eigene Projektverwaltung
- Rechnungsstellung
- Mitarbeiterverwaltung
- Eigenes Cloud-Backend
- Eigene Freigabe-Engine
- Abonnementverwaltung

Das alles übernimmt weiterhin ERPNext.

**Unser USP:** Eine schnelle, schöne, native Desktop-Zeiterfassung für ERPNext, ohne zusätzlichen Server, ohne Abonnement und ohne unnötige Komplexität.