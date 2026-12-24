use serde_json::Value;
use std::io::Write;
use tauri::{
    Emitter, Manager,
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
};

#[tauri::command]
fn load_state(app: tauri::AppHandle) -> Result<Option<Value>, String> {
    let path = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("workspace.json");
    match std::fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map(Some).map_err(|_| "Die lokale Datendatei ist beschädigt. Bitte workspace.json sichern und prüfen; sie wird nicht überschrieben.".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Lokale Daten konnten nicht gelesen werden: {e}")),
    }
}

#[tauri::command]
fn save_state(app: tauri::AppHandle, data: Value) -> Result<(), String> {
    let directory = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
    let mut temporary = tempfile::NamedTempFile::new_in(&directory).map_err(|e| e.to_string())?;
    let bytes = serde_json::to_vec_pretty(&data).map_err(|e| e.to_string())?;
    temporary.write_all(&bytes).map_err(|e| e.to_string())?;
    temporary.as_file().sync_all().map_err(|e| e.to_string())?;
    temporary
        .persist(directory.join("workspace.json"))
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .setup(|app| {
            let show = MenuItem::with_id(app, "show", "Tockery öffnen", true, None::<&str>)?;
            let timer =
                MenuItem::with_id(app, "timer", "Timer starten / stoppen", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Tockery beenden", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &timer, &quit])?;
            let mut tray = TrayIconBuilder::new()
                .tooltip("Tockery · Zeit für gute Arbeit")
                .menu(&menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "quit" => app.exit(0),
                    "timer" => {
                        let _ = app.emit("toggle-timer", ());
                    }
                    "show" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                    _ => (),
                });
            #[cfg(target_os = "macos")]
            {
                tray = tray
                    .icon(tauri::include_image!(
                        "icons/tray/tockery-tray-black-32.png"
                    ))
                    .icon_as_template(true);
            }
            #[cfg(not(target_os = "macos"))]
            {
                tray = tray.icon(tauri::include_image!(
                    "icons/tray/tockery-tray-white-32.png"
                ));
            }
            // Without a tray, keep normal close behavior so the app stays accessible.
            if tray.build(app).is_ok() {
                if let Some(window) = app.get_webview_window("main") {
                    let handle = window.clone();
                    window.on_window_event(move |event| {
                        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                            api.prevent_close();
                            let _ = handle.hide();
                        }
                    });
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![load_state, save_state])
        .run(tauri::generate_context!())
        .expect("Tockery konnte nicht gestartet werden");
}
