use serde::Deserialize;
use std::{collections::HashMap, sync::Mutex};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Wry,
    image::Image,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

const TRAY: &str = "tockery";
const MINI: &str = "mini";
/// Passed at login, so the app starts in the tray.
pub const HIDDEN: &str = "--hidden";

#[derive(Default, Deserialize)]
pub struct TrayMenu {
    running: Option<String>,
    recent: Vec<String>,
    mini: bool,
    german: bool,
}

pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// A single ampersand would become a keyboard mnemonic.
fn label(text: &str) -> String {
    text.replace('&', "&&")
}

fn build_menu(app: &AppHandle, model: &TrayMenu) -> tauri::Result<Menu<Wry>> {
    let item = |id: &str, text: &str, enabled| MenuItem::with_id(app, id, text, enabled, None::<&str>);
    let text = |german: &'static str, english: &'static str| if model.german { german } else { english };
    let menu = Menu::new(app)?;
    if let Some(running) = &model.running {
        menu.append(&item("running", &label(running), false)?)?;
    }
    let toggle = if model.running.is_some() { text("Timer stoppen", "Stop timer") } else { text("Timer starten", "Start timer") };
    menu.append(&item("timer", toggle, true)?)?;
    if !model.recent.is_empty() {
        menu.append(&PredefinedMenuItem::separator(app)?)?;
        let title = if model.running.is_some() { text("Wechseln zu", "Switch to") } else { text("Zuletzt", "Recent") };
        menu.append(&item("recent", title, false)?)?;
        for (index, text) in model.recent.iter().enumerate() {
            menu.append(&item(&format!("recent:{index}"), &label(text), true)?)?;
        }
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&item("show", text("Tockery öffnen", "Open Tockery"), true)?)?;
    let mini = if model.mini { text("Mini-Tracker ausblenden", "Hide mini tracker") } else { text("Mini-Tracker anzeigen", "Show mini tracker") };
    menu.append(&item("mini", mini, true)?)?;
    menu.append(&item("quit", text("Tockery beenden", "Quit Tockery"), true)?)?;
    Ok(menu)
}

fn tray_icon(running: bool) -> Image<'static> {
    #[cfg(target_os = "macos")]
    let icon = tauri::include_image!("icons/tray/tockery-tray-black-32.png");
    #[cfg(not(target_os = "macos"))]
    let icon = tauri::include_image!("icons/tray/tockery-tray-white-32.png");
    if running { with_dot(&icon) } else { icon }
}

/// Marks a running timer with an orange dot in the lower right corner.
fn with_dot(icon: &Image<'_>) -> Image<'static> {
    let (width, height) = (icon.width(), icon.height());
    let mut rgba = icon.rgba().to_vec();
    let radius = width as f32 * 0.22;
    let (cx, cy) = (width as f32 - radius - 0.5, height as f32 - radius - 0.5);
    for (index, pixel) in rgba.chunks_exact_mut(4).enumerate() {
        let (x, y) = (index as u32 % width, index as u32 / width);
        let distance = (x as f32 - cx).hypot(y as f32 - cy);
        if distance <= radius {
            pixel.copy_from_slice(&[0xf4, 0x9b, 0x54, 0xff]);
        } else if distance <= radius + 2.0 {
            pixel[3] = 0;
        }
    }
    Image::new_owned(rgba, width, height)
}

#[tauri::command]
pub fn update_tray(app: AppHandle, model: TrayMenu) -> Result<(), String> {
    let Some(tray) = app.tray_by_id(TRAY) else { return Ok(()) };
    let menu = build_menu(&app, &model).map_err(|e| e.to_string())?;
    tray.set_menu(Some(menu)).map_err(|e| e.to_string())?;
    tray.set_icon_templated(Some(tray_icon(model.running.is_some())))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn tray_tooltip(app: AppHandle, text: String) -> Result<(), String> {
    match app.tray_by_id(TRAY) {
        Some(tray) => tray.set_tooltip(Some(text)).map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Hash, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ShortcutAction {
    Timer,
    Window,
}

#[derive(Default)]
struct ActiveShortcuts(Mutex<HashMap<ShortcutAction, Shortcut>>);

/// Brings Tockery to the front, or hides it if it already is.
fn toggle_main(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else { return };
    let in_front = window.is_visible().unwrap_or(false)
        && !window.is_minimized().unwrap_or(false)
        && window.is_focused().unwrap_or(false);
    if !in_front {
        show_main(app);
    } else if app.tray_by_id(TRAY).is_some() {
        let _ = window.hide();
    } else {
        let _ = window.minimize();
    }
}

/// Replaces the shortcut of an action. A rejected one leaves the previous one active.
#[tauri::command]
pub fn set_shortcut(app: AppHandle, action: ShortcutAction, shortcut: Option<String>) -> Result<(), String> {
    let next = shortcut
        .map(|text| text.parse::<Shortcut>())
        .transpose()
        .map_err(|_| "Dieses Tastenkürzel wird nicht unterstützt.")?;
    let state = app.state::<ActiveShortcuts>();
    let mut active = state.0.lock().map_err(|e| e.to_string())?;
    if active.get(&action) == next.as_ref() {
        return Ok(());
    }
    let shortcuts = app.global_shortcut();
    if let Some(next) = next {
        shortcuts
            .on_shortcut(next, move |app, _, event| {
                if event.state() != ShortcutState::Pressed {
                    return;
                }
                match action {
                    ShortcutAction::Timer => {
                        let _ = app.emit_to("main", "toggle-timer", ());
                    }
                    ShortcutAction::Window => toggle_main(app),
                }
            })
            .map_err(|_| "Das Tastenkürzel ist schon von einem anderen Programm belegt oder wird vom System nicht zugelassen.")?;
    }
    let previous = match next {
        Some(next) => active.insert(action, next),
        None => active.remove(&action),
    };
    if let Some(previous) = previous {
        let _ = shortcuts.unregister(previous);
    }
    Ok(())
}

/// Changes the launch at login if requested and returns the actual state.
#[tauri::command]
pub fn autostart(app: AppHandle, enabled: Option<bool>) -> Result<bool, String> {
    let launcher = app.autolaunch();
    let current = launcher.is_enabled().map_err(|e| e.to_string())?;
    match enabled {
        Some(true) if !current => launcher.enable(),
        Some(false) if current => launcher.disable(),
        _ => return Ok(current),
    }
    .map_err(|e| format!("Der Autostart konnte nicht geändert werden: {e}"))?;
    launcher.is_enabled().map_err(|e| e.to_string())
}

/// Uses the saved position if it is still on a screen, otherwise the lower right corner.
fn place_mini(window: &WebviewWindow, saved: Option<(i32, i32)>) -> tauri::Result<()> {
    let size = window.outer_size()?;
    let (width, height) = (size.width as i32, size.height as i32);
    if let Some((x, y)) = saved {
        let (cx, cy) = (x + width / 2, y + height / 2);
        let on_screen = window.available_monitors()?.iter().any(|m| {
            let (origin, area) = (m.position(), m.size());
            (origin.x..origin.x + area.width as i32).contains(&cx) && (origin.y..origin.y + area.height as i32).contains(&cy)
        });
        if on_screen {
            return window.set_position(PhysicalPosition::new(x, y));
        }
    }
    if let Some(monitor) = window.primary_monitor()? {
        let area = monitor.work_area();
        let margin = (16.0 * monitor.scale_factor()) as i32;
        window.set_position(PhysicalPosition::new(
            area.position.x + area.size.width as i32 - width - margin,
            area.position.y + area.size.height as i32 - height - margin,
        ))?;
    }
    Ok(())
}

/// Async, because creating a window in a synchronous command can deadlock on Windows.
#[tauri::command]
pub async fn show_mini(app: AppHandle, visible: bool, position: Option<(i32, i32)>) -> Result<(), String> {
    let open = || -> tauri::Result<()> {
        if let Some(window) = app.get_webview_window(MINI) {
            return if visible { window.show() } else { window.hide() };
        }
        if !visible {
            return Ok(());
        }
        let window = WebviewWindowBuilder::new(&app, MINI, WebviewUrl::App("index.html".into()))
            .title("Tockery Mini-Tracker")
            .inner_size(360.0, 72.0)
            .resizable(false)
            .maximizable(false)
            .minimizable(false)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .focused(false)
            .visible(false)
            .build()?;
        let handle = app.clone();
        window.on_window_event(move |event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = handle.emit_to("main", "mini-window", ());
            }
        });
        place_mini(&window, position)?;
        window.show()
    };
    open().map_err(|e| format!("Der Mini-Tracker konnte nicht geöffnet werden: {e}"))
}

pub fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    app.manage(ActiveShortcuts::default());
    let menu = build_menu(app.handle(), &TrayMenu::default())?;
    let tray = TrayIconBuilder::with_id(TRAY)
        .tooltip("Tockery")
        .icon_templated(tray_icon(false))
        .menu(&menu)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "quit" => app.exit(0),
            "timer" => {
                let _ = app.emit_to("main", "toggle-timer", ());
            }
            "show" => show_main(app),
            "mini" => {
                let _ = app.emit_to("main", "mini-window", ());
            }
            id => {
                if let Some(index) = id.strip_prefix("recent:").and_then(|i| i.parse::<usize>().ok()) {
                    let _ = app.emit_to("main", "start-recent", index);
                }
            }
        });
    // Without a tray, keep normal close behavior so the app stays accessible.
    // The frontend draws the title bar on Windows.
    #[cfg(windows)]
    if let Some(window) = app.get_webview_window("main") {
        window.set_decorations(false)?;
    }
    let has_tray = tray.build(app).is_ok();
    if !has_tray || !std::env::args().any(|arg| arg == HIDDEN) {
        show_main(app.handle());
    }
    if let Some(window) = app.get_webview_window("main") {
        let handle = window.clone();
        window.on_window_event(move |event| match event {
            tauri::WindowEvent::CloseRequested { api, .. } if has_tray => {
                api.prevent_close();
                let _ = handle.hide();
            }
            // The mini tracker alone must not keep the app running.
            tauri::WindowEvent::Destroyed => handle.app_handle().exit(0),
            _ => (),
        });
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn marks_the_running_timer_in_the_icon() {
        let (idle, running) = (tray_icon(false), tray_icon(true));
        assert_eq!((idle.width(), idle.height()), (running.width(), running.height()));
        let corner = |icon: &Image| icon.rgba()[(24 * icon.width() as usize + 24) * 4..][..4].to_vec();
        assert_eq!(corner(&running), [0xf4, 0x9b, 0x54, 0xff]);
        assert_ne!(corner(&idle), corner(&running));
    }
}
