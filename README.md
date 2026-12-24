# Tockery

Tockery ist die Desktop-Zeiterfassung für den Vulpery-Workflow mit ERPNext. Der [Funktionskatalog](docs/FUNKTIONSKATALOG.md) enthält den vollständigen Umfang von P0 bis P2.

## Lokal starten

Vorausgesetzt sind Node.js, pnpm, Rust und die [Tauri-Systemabhängigkeiten](https://v2.tauri.app/start/prerequisites/).

```sh
pnpm install
pnpm tauri dev
```

`pnpm dev` startet die lokale Browser-Vorschau. Der Frontend-Build läuft mit `pnpm build`, der Desktop-Build mit `pnpm tauri build`. Die UI nutzt React, [shadcn/ui](https://ui.shadcn.com/docs/installation/vite) und [Tailwind CSS](https://tailwindcss.com/docs/installation/using-vite). Die UI-Komponenten liegen in `src/components/ui`.

## Prüfung

```sh
pnpm test
pnpm exec playwright install chromium --only-shell
pnpm test:e2e
cargo test --manifest-path src-tauri/Cargo.toml
```
