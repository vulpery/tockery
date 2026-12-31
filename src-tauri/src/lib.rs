mod browser_login;
#[cfg(desktop)]
mod desktop;

use reqwest::{Client, Method, Url};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{io::Write, time::Duration};
use tauri::Manager;

#[cfg(target_os = "android")]
use keyring_core as keyring;
#[cfg(target_os = "android")]
use tauri_plugin_timer_notification::{RunningTimer, TimerNotificationExt};

#[derive(Clone, Deserialize)]
struct Connection {
    server: String,
    #[serde(flatten)]
    auth: Auth,
}

#[derive(Clone, Deserialize)]
#[serde(untagged, rename_all_fields = "camelCase")]
enum Auth {
    Browser { client_id: String },
    ApiKey { api_key: String },
}

fn server_url(server: &str) -> Result<Url, String> {
    let url = Url::parse(server.trim()).map_err(|_| "Ungültige Server-URL.")?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if (url.scheme() != "https" && !(url.scheme() == "http" && local))
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.path() != "/"
        || url.host_str().is_none()
    {
        return Err("Bitte eine HTTPS-Serveradresse ohne Pfad oder Zugangsdaten angeben (HTTP nur für localhost).".into());
    }
    Ok(url)
}

fn credential(connection: &Connection) -> Result<keyring::Entry, String> {
    let server = server_url(&connection.server)?;
    let account = match &connection.auth {
        Auth::ApiKey { api_key } => format!("{server}|{api_key}"),
        Auth::Browser { client_id } => format!("{server}|oauth|{client_id}"),
    };
    keyring::Entry::new("com.vulpery.tockery", &account)
        .map_err(|_| "Das Betriebssystem-Keyring ist nicht verfügbar.".into())
}

fn endpoint_allowed(method: &str, path: &str) -> bool {
    match method {
        "GET" => matches!(
            path,
            "api/method/frappe.auth.get_logged_user"
                | "api/method/frappe.client.get_list"
                | "api/method/frappe.client.get"
        ),
        "POST" => matches!(
            path,
            "api/resource/Timesheet"
                | "api/method/frappe.client.save"
                | "api/method/frappe.client.submit"
                | "api/method/frappe.model.workflow.get_transitions"
                | "api/method/frappe.model.workflow.apply_workflow"
        ),
        "DELETE" => path
            .strip_prefix("api/resource/Timesheet/")
            .is_some_and(|name| {
                !name.is_empty()
                    && name
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || b"-_.".contains(&c))
                    && !matches!(name, "." | "..")
            }),
        _ => false,
    }
}

fn http_client() -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(30))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "HTTP-Client konnte nicht gestartet werden.".into())
}

async fn request(
    connection: &Connection,
    authorization: &str,
    method: &str,
    path: &str,
    payload: Value,
) -> Result<Value, String> {
    if !endpoint_allowed(method, path) {
        return Err("Dieser API-Aufruf ist nicht erlaubt.".into());
    }
    let url = server_url(&connection.server)?
        .join(path)
        .map_err(|_| "Ungültiger API-Pfad.")?;
    let client = http_client()?;
    let mut req = client
        .request(
            Method::from_bytes(method.as_bytes()).map_err(|_| "Ungültige HTTP-Methode.")?,
            url,
        )
        .header("Authorization", authorization)
        .header("Accept", "application/json");
    if method == "GET" {
        if let Some(fields) = payload.as_object() {
            let query: Vec<(String, String)> = fields
                .iter()
                .map(|(key, value)| {
                    (
                        key.clone(),
                        value
                            .as_str()
                            .map(str::to_owned)
                            .unwrap_or_else(|| value.to_string()),
                    )
                })
                .collect();
            req = req.query(&query);
        }
    } else if method != "DELETE" {
        req = req.json(&payload);
    }
    let response = req.send().await.map_err(|_| "ERPNext ist nicht erreichbar. Bei Schreibvorgängen wird der Übertragungsstatus vor einem erneuten Versuch geprüft.".to_string())?;
    let status = response.status();
    let body: Value = response
        .json()
        .await
        .map_err(|_| "ERPNext hat keine gültige JSON-Antwort geliefert.".to_string())?;
    if !status.is_success() || body.get("exc_type").is_some() {
        // Never forward server tracebacks, which may contain private data or request headers.
        let kind = body
            .get("exc_type")
            .and_then(Value::as_str)
            .unwrap_or("APIError");
        let server_reason = server_message(&body);
        let explanation = match kind {
            "TimestampMismatchError" => {
                "Der Eintrag wurde in ERPNext geändert. Bitte den Serverstand übernehmen."
            }
            "PermissionError" | "AuthenticationError" => {
                "Bitte Zugangsdaten und Benutzerberechtigungen prüfen."
            }
            "OverlapError" => "Der Zeitraum überschneidet sich mit einem bestehenden Timesheet.",
            _ => server_reason.as_deref().unwrap_or(
                "Bitte Pflichtfelder, Berechtigungen und den Timesheet-Workflow in ERPNext prüfen.",
            ),
        };
        return Err(format!(
            "ERPNext HTTP {} ({kind}): {explanation}",
            status.as_u16()
        ));
    }
    Ok(body)
}

/// The message ERPNext shows its own users for a rejected request, as plain text.
fn server_message(body: &Value) -> Option<String> {
    let raw: Vec<String> = serde_json::from_str(body.get("_server_messages")?.as_str()?).ok()?;
    let messages: Vec<Value> = raw.iter().filter_map(|m| serde_json::from_str(m).ok()).collect();
    // Earlier entries may only be warnings.
    let rejected = |m: &&Value| m.get("raise_exception").is_some_and(|v| v == &json!(1) || v == &json!(true));
    let html = messages.iter().rfind(rejected).or(messages.last())?.get("message")?.as_str()?;
    let mut text = String::new();
    let mut in_tag = false;
    for c in html.chars() {
        match c {
            '<' => in_tag = true,
            '>' if in_tag => {
                in_tag = false;
                text.push(' ');
            }
            _ if !in_tag => text.push(c),
            _ => (),
        }
    }
    for (entity, plain) in [("&nbsp;", " "), ("&lt;", "<"), ("&gt;", ">"), ("&quot;", "\""), ("&#39;", "'"), ("&amp;", "&")] {
        text = text.replace(entity, plain);
    }
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ").replace(" .", ".");
    (!text.is_empty()).then(|| text.chars().take(300).collect())
}

async fn logged_user(connection: &Connection, authorization: &str) -> Result<String, String> {
    let response = request(
        connection,
        authorization,
        "GET",
        "api/method/frappe.auth.get_logged_user",
        json!({}),
    )
    .await?;
    response["message"]
        .as_str()
        .filter(|user| !user.is_empty() && *user != "Guest")
        .map(str::to_owned)
        .ok_or_else(|| "Anmeldung fehlgeschlagen.".into())
}

async fn save_credential(connection: &Connection, secret: String) -> Result<(), String> {
    let connection = connection.clone();
    tauri::async_runtime::spawn_blocking(move || {
        credential(&connection)?
            .set_password(&secret)
            .map_err(|_| "Zugangsdaten konnten nicht sicher im Keyring gespeichert werden.".into())
    })
    .await
    .map_err(|_| "Keyring-Aufruf fehlgeschlagen.")?
}

async fn read_credential(connection: &Connection) -> Result<String, String> {
    let connection = connection.clone();
    tauri::async_runtime::spawn_blocking(move || {
        credential(&connection)?
            .get_password()
            .map_err(|_| "Kein Zugang im Keyring gefunden. Bitte erneut verbinden.".into())
    })
    .await
    .map_err(|_| "Keyring-Aufruf fehlgeschlagen.")?
}

#[tauri::command]
async fn erp_request(
    connection: Connection,
    method: String,
    path: String,
    payload: Value,
) -> Result<Value, String> {
    let authorization = browser_login::authorization(&connection).await?;
    request(&connection, &authorization, &method, &path, payload).await
}

#[tauri::command]
async fn forget_connection(connection: Connection) -> Result<(), String> {
    let _guard = browser_login::CREDENTIAL_LOCK.lock().await;
    tauri::async_runtime::spawn_blocking(move || {
        match credential(&connection)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err("Zugang konnte nicht aus dem Keyring entfernt werden.".into()),
        }
    })
    .await
    .map_err(|_| "Keyring-Aufruf fehlgeschlagen.")?
}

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

#[cfg(target_os = "android")]
#[tauri::command]
async fn timer_notification(app: tauri::AppHandle, timer: Option<RunningTimer>) -> Result<(), String> {
    match timer {
        Some(timer) => app.timer_notification().show(timer).await,
        None => app.timer_notification().hide().await,
    }
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
fn timer_notification(_timer: Option<Value>) {}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            desktop::show_main(app);
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![desktop::HIDDEN]),
        ))
        .setup(desktop::setup);
    #[cfg(mobile)]
    let builder = builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        )
        .setup(|_| {
            #[cfg(target_os = "android")]
            keyring_core::set_default_store(android_native_keyring_store::Store::new()?);
            Ok(())
        });
    #[cfg(target_os = "android")]
    let builder = builder.plugin(tauri_plugin_timer_notification::init());

    builder
        .invoke_handler(tauri::generate_handler![
            browser_login::register_browser_client,
            browser_login::connect_browser,
            erp_request,
            forget_connection,
            load_state,
            save_state,
            timer_notification,
            #[cfg(desktop)]
            desktop::update_tray,
            #[cfg(desktop)]
            desktop::tray_tooltip,
            #[cfg(desktop)]
            desktop::set_shortcut,
            #[cfg(desktop)]
            desktop::autostart,
            #[cfg(desktop)]
            desktop::show_mini
        ])
        .build(tauri::generate_context!())
        .expect("Tockery could not be started")
        .run(|_app, _event| {
            // A click on the Dock icon brings back the window that closing only hides.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                desktop::show_main(_app);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_server_urls() {
        assert!(server_url("https://erp.example.com").is_ok());
        assert!(server_url("http://localhost:8000").is_ok());
        for invalid in [
            "http://erp.example.com",
            "https://user:secret@example.com",
            "https://example.com/api",
            "https://example.com?token=secret",
            "file:///etc/passwd",
        ] {
            assert!(server_url(invalid).is_err(), "{invalid}");
        }
    }
    #[test]
    fn reads_the_reason_of_a_rejected_request() {
        let warning = json!({"message": "Nur ein Hinweis"}).to_string();
        let error = json!({"message": "Row 3: Activity Type <strong>Dev &amp; Ops</strong> is disabled", "raise_exception": 1}).to_string();
        let body = json!({"exc": "Traceback", "_server_messages": json!([error, warning]).to_string()});
        assert_eq!(server_message(&body).unwrap(), "Row 3: Activity Type Dev & Ops is disabled");
        assert_eq!(server_message(&json!({"exc": "Traceback"})), None);
        assert_eq!(server_message(&json!({"_server_messages": "kaputt"})), None);
    }
    #[test]
    fn restricts_api_surface() {
        assert!(endpoint_allowed("POST", "api/resource/Timesheet"));
        assert!(endpoint_allowed("POST", "api/method/frappe.client.submit"));
        assert!(endpoint_allowed(
            "POST",
            "api/method/frappe.model.workflow.apply_workflow"
        ));
        assert!(!endpoint_allowed("POST", "api/method/frappe.client.delete"));
        assert!(!endpoint_allowed("POST", "api/resource/User"));
        assert!(!endpoint_allowed("GET", "https://example.com"));
        assert!(!endpoint_allowed(
            "DELETE",
            "api/resource/Timesheet/../User"
        ));
    }
}
