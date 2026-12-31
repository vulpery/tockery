use crate::{
    Auth, Connection, http_client, logged_user, read_credential, save_credential, server_url,
};
use oauth2::{
    AuthType, AuthUrl, AuthorizationCode, ClientId, CsrfToken, EndpointNotSet, EndpointSet,
    PkceCodeChallenge, RedirectUrl, RefreshToken, Scope, TokenResponse, TokenUrl,
    basic::BasicClient,
};
use reqwest::Url;
use serde::{Deserialize, Serialize};
#[cfg(desktop)]
use std::time::Instant;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
#[cfg(desktop)]
use tauri::Manager;
#[cfg(desktop)]
use tiny_http::{Header, Method, Response, Server};

#[cfg(desktop)]
const CALLBACK: &str = "http://127.0.0.1:49167/oauth/callback";
const CALLBACK_PATH: &str = "/oauth/callback";
const LOGIN_TIMEOUT: Duration = Duration::from_secs(180);

#[cfg(desktop)]
fn browser_redirect(_app: &tauri::AppHandle) -> Result<String, String> {
    Ok(CALLBACK.into())
}

#[cfg(mobile)]
fn browser_redirect(app: &tauri::AppHandle) -> Result<String, String> {
    let settings = app
        .config()
        .plugins
        .0
        .get("deep-link")
        .and_then(|plugin| plugin.get("mobile"))
        .and_then(serde_json::Value::as_array)
        .and_then(|links| {
            links.iter().find(|link| {
                link["appLink"].as_bool() == Some(true)
                    && link["path"].as_array().is_some_and(|paths| {
                        paths
                            .iter()
                            .any(|path| path.as_str() == Some(CALLBACK_PATH))
                    })
                    && link["scheme"].as_array().is_some_and(|schemes| {
                        schemes
                            .iter()
                            .any(|scheme| scheme.as_str() == Some("https"))
                    })
            })
        });
    let host = settings
        .and_then(|link| link["host"].as_str())
        .ok_or("Die HTTPS-Rücksprungadresse für die mobile Anmeldung fehlt in diesem Build.")?;
    mobile_redirect(host).map(|url| url.to_string())
}

#[cfg(any(mobile, test))]
fn mobile_redirect(host: &str) -> Result<Url, String> {
    let url = Url::parse(&format!("https://{host}{CALLBACK_PATH}"))
        .map_err(|_| "Ungültige mobile Rücksprungadresse.")?;
    if url.host_str() != Some(host)
        || url.path() != CALLBACK_PATH
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || !host.contains('.')
    {
        return Err("Ungültige mobile Rücksprungadresse.".into());
    }
    Ok(url)
}

// Serialize refreshes so parallel catalog requests cannot rotate the same token twice.
pub(crate) static CREDENTIAL_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
type OAuthClient =
    BasicClient<EndpointSet, EndpointNotSet, EndpointNotSet, EndpointNotSet, EndpointSet>;

const REGISTRATION_PATH: &str = "/api/method/frappe.integrations.oauth2.register_client";

#[derive(Deserialize)]
struct PublicRegistration {
    client_id: String,
    client_secret: Option<String>,
}

#[tauri::command]
pub(crate) async fn register_browser_client(
    app: tauri::AppHandle,
    server: String,
) -> Result<String, String> {
    let base = server_url(&server)?;
    let redirect = browser_redirect(&app)?;
    #[cfg(desktop)]
    let company_client = option_env!("TOCKERY_OAUTH_CLIENT_ID");
    #[cfg(mobile)]
    let company_client = option_env!("TOCKERY_MOBILE_OAUTH_CLIENT_ID");
    // A company build can use a centrally registered client for this exact origin.
    if let (Some(site), Some(client_id)) = (option_env!("TOCKERY_ERPNEXT_URL"), company_client) {
        if server_url(site).is_ok_and(|configured| configured == base)
            && !client_id.trim().is_empty()
        {
            return Ok(client_id.trim().to_owned());
        }
    }
    request_registration(base, &redirect).await
}

async fn request_registration(base: Url, redirect: &str) -> Result<String, String> {
    let endpoint = base
        .join(REGISTRATION_PATH)
        .map_err(|_| "Ungültiger ERPNext-Endpunkt.")?;
    let response = http_client()?
        .post(endpoint)
        .header("Accept", "application/json")
        .json(&serde_json::json!({
            "client_name": "Tockery",
            "redirect_uris": [redirect],
            "token_endpoint_auth_method": "none",
            "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"],
            "scope": "all",
        }))
        .send()
        .await
        .map_err(|_| "ERPNext ist unter dieser Domain nicht erreichbar.")?;
    if response.status().as_u16() == 429 {
        return Err("ERPNext hat vorübergehend zu viele Anmeldeanfragen erhalten. Bitte später erneut versuchen.".into());
    }
    let unavailable = "Für diese ERPNext-Domain ist die Browser-Anmeldung noch nicht eingerichtet. Bitte eure ERPNext-Administration um Freischaltung für Tockery.";
    let registration: PublicRegistration = response
        .error_for_status()
        .map_err(|_| unavailable)?
        .json()
        .await
        .map_err(|_| unavailable)?;
    if registration.client_id.trim().is_empty()
        || registration
            .client_secret
            .is_some_and(|secret| !secret.is_empty())
    {
        return Err(unavailable.into());
    }
    Ok(registration.client_id.trim().to_owned())
}

fn client(connection: &Connection, redirect: Option<&str>) -> Result<OAuthClient, String> {
    let Auth::Browser { client_id } = &connection.auth else {
        return Err("Für die Browser-Anmeldung fehlt die OAuth-Client-ID.".into());
    };
    if client_id.trim().is_empty() {
        return Err("Für die Browser-Anmeldung fehlt die OAuth-Client-ID.".into());
    }
    let base = server_url(&connection.server)?;
    let endpoint = |name| {
        base.join(name)
            .map(|url| url.to_string())
            .map_err(|_| "Ungültiger OAuth-Endpunkt.".to_string())
    };
    let auth_url = AuthUrl::new(endpoint("api/method/frappe.integrations.oauth2.authorize")?)
        .map_err(|_| "Ungültiger OAuth-Autorisierungsendpunkt.")?;
    let token_url = TokenUrl::new(endpoint("api/method/frappe.integrations.oauth2.get_token")?)
        .map_err(|_| "Ungültiger OAuth-Tokenendpunkt.")?;
    let client = BasicClient::new(ClientId::new(client_id.clone()))
        .set_auth_type(AuthType::RequestBody)
        .set_auth_uri(auth_url)
        .set_token_uri(token_url);
    match redirect {
        Some(redirect) => Ok(client.set_redirect_uri(
            RedirectUrl::new(redirect.to_owned())
                .map_err(|_| "Ungültige Rücksprungadresse für ERPNext.")?,
        )),
        None => Ok(client),
    }
}

enum Callback {
    Code(String),
    Denied,
}

#[cfg(desktop)]
fn parse_callback(target: &str, state: &str) -> Option<Callback> {
    let (path, query) = target.split_once('?')?;
    if path != CALLBACK_PATH {
        return None;
    }
    let uri = Url::parse(&format!("{CALLBACK}?{query}")).ok()?;
    decode_callback(&uri, state)
}

fn decode_callback(uri: &Url, state: &str) -> Option<Callback> {
    let states: Vec<_> = uri
        .query_pairs()
        .filter(|(k, _)| k == "state")
        .map(|(_, v)| v)
        .collect();
    if states.len() != 1 || states[0] != state {
        return None;
    }
    if uri.query_pairs().any(|(key, _)| key == "error") {
        return Some(Callback::Denied);
    }
    let codes: Vec<_> = uri
        .query_pairs()
        .filter(|(k, _)| k == "code")
        .map(|(_, v)| v)
        .collect();
    if codes.len() != 1 || codes[0].is_empty() {
        return None;
    }
    Some(Callback::Code(codes[0].to_string()))
}

#[cfg(desktop)]
fn authorize_in_browser(url: Url, state: String) -> Result<String, String> {
    // Frappe versions with exact redirect matching need a registered, fixed port.
    let server = Server::http("127.0.0.1:49167").map_err(|_| {
        "Der lokale Anmeldeport 49167 ist belegt. Bitte erneut versuchen.".to_string()
    })?;
    tauri_plugin_opener::open_url(url.as_str(), None::<&str>)
        .map_err(|_| "Der Standardbrowser konnte nicht geöffnet werden.")?;
    wait_for_callback(&server, &state, LOGIN_TIMEOUT)
}

#[cfg(desktop)]
fn wait_for_callback(server: &Server, state: &str, timeout: Duration) -> Result<String, String> {
    let deadline = Instant::now() + timeout;
    while let Some(remaining) = deadline.checked_duration_since(Instant::now()) {
        let request = server
            .recv_timeout(remaining)
            .map_err(|_| "Die Rückkehr aus dem Browser ist fehlgeschlagen.")?;
        let Some(request) = request else {
            break;
        };
        let callback = (request.method() == &Method::Get)
            .then(|| parse_callback(request.url(), state))
            .flatten();
        // The page is shown by the browser, so it follows the language of the browser.
        let german = request.headers().iter().any(|header| {
            header.field.equiv("Accept-Language") && header.value.as_str().to_lowercase().starts_with("de")
        });
        let (status, message, english) = match &callback {
            Some(Callback::Code(_)) => (
                200,
                "Du kannst diesen Tab schließen. Tockery schließt die Anmeldung ab.",
                "You can close this tab. Tockery is finishing the sign-in.",
            ),
            Some(Callback::Denied) => (
                200,
                "Die Anmeldung wurde abgebrochen. Du kannst diesen Tab schließen.",
                "The sign-in was cancelled. You can close this tab.",
            ),
            None => (400, "Keine gültige Tockery-Anmeldung.", "Not a valid Tockery sign-in."),
        };
        let (lang, message) = if german { ("de", message) } else { ("en", english) };
        let page = format!(
            "<!doctype html><html lang=\"{lang}\"><meta charset=\"utf-8\"><title>Tockery</title><p>{message}</p></html>"
        );
        let _ = request.respond(
            Response::from_string(page)
                .with_status_code(status)
                .with_header(
                    Header::from_bytes("Content-Type", "text/html; charset=utf-8").unwrap(),
                )
                .with_header(Header::from_bytes("Cache-Control", "no-store").unwrap())
                .with_header(Header::from_bytes("Referrer-Policy", "no-referrer").unwrap()),
        );
        match callback {
            Some(Callback::Code(code)) => return Ok(code),
            Some(Callback::Denied) => return Err("Die Browser-Anmeldung wurde abgebrochen.".into()),
            None => continue,
        }
    }
    Err("Die Browser-Anmeldung wurde nicht innerhalb von drei Minuten abgeschlossen.".into())
}

#[cfg(any(mobile, test))]
fn parse_app_link(link: &Url, expected: &Url, state: &str) -> Option<Callback> {
    if link.origin() != expected.origin()
        || link.path() != expected.path()
        || !link.username().is_empty()
        || link.password().is_some()
        || link.fragment().is_some()
    {
        return None;
    }
    decode_callback(link, state)
}

#[cfg(mobile)]
async fn authorize_in_mobile_browser(
    app: &tauri::AppHandle,
    url: Url,
    redirect: &str,
    state: String,
) -> Result<String, String> {
    use tauri::Listener;
    use tauri_plugin_deep_link::DeepLinkExt;
    use tauri_plugin_opener::OpenerExt;

    let expected = Url::parse(redirect).map_err(|_| "Ungültige mobile Rücksprungadresse.")?;
    let (send, receive) = tokio::sync::oneshot::channel();
    let pending = std::sync::Mutex::new(Some(send));
    let listener = app.deep_link().on_open_url(move |event| {
        let callback = event
            .urls()
            .iter()
            .find_map(|link| parse_app_link(link, &expected, &state));
        if let Some(callback) = callback {
            if let Some(send) = pending.lock().ok().and_then(|mut slot| slot.take()) {
                let _ = send.send(callback);
            }
        }
    });
    let outcome = match app.opener().open_url(url.to_string(), None::<&str>) {
        Ok(()) => tokio::time::timeout(LOGIN_TIMEOUT, receive)
            .await
            .map_err(|_| "Die Browser-Anmeldung ist abgelaufen. Bitte erneut anmelden.")
            .and_then(|received| {
                received.map_err(|_| "Der Rücksprung aus dem Browser ist fehlgeschlagen.")
            }),
        Err(_) => Err("Der Standardbrowser konnte nicht geöffnet werden."),
    };
    app.unlisten(listener);
    match outcome? {
        Callback::Code(code) => Ok(code),
        Callback::Denied => Err("Die Browser-Anmeldung wurde abgebrochen.".into()),
    }
}

#[derive(Serialize, Deserialize)]
struct StoredTokens {
    access_token: String,
    refresh_token: Option<String>,
    expires_at: u64,
}

fn seconds_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

impl StoredTokens {
    fn from_response(
        response: &impl TokenResponse,
        previous_refresh_token: Option<String>,
    ) -> Self {
        Self {
            access_token: response.access_token().secret().clone(),
            refresh_token: response
                .refresh_token()
                .map(|token| token.secret().clone())
                .or(previous_refresh_token),
            expires_at: seconds_now().saturating_add(
                response
                    .expires_in()
                    .unwrap_or(Duration::from_secs(3600))
                    .as_secs(),
            ),
        }
    }
    async fn save(&self, connection: &Connection) -> Result<(), String> {
        let json = serde_json::to_string(self)
            .map_err(|_| "Die Anmeldeinformationen konnten nicht gespeichert werden.")?;
        save_credential(connection, json).await
    }
    fn header(&self) -> String {
        format!("Bearer {}", self.access_token)
    }
}

pub(crate) async fn authorization(connection: &Connection) -> Result<String, String> {
    let _guard = CREDENTIAL_LOCK.lock().await;
    let secret = read_credential(connection).await?;
    if let Auth::ApiKey { api_key } = &connection.auth {
        return Ok(format!("token {api_key}:{secret}"));
    }
    let tokens: StoredTokens =
        serde_json::from_str(&secret).map_err(|_| "Bitte erneut im Browser anmelden.")?;
    if tokens.expires_at > seconds_now().saturating_add(30) {
        return Ok(tokens.header());
    }
    let refresh_token = tokens
        .refresh_token
        .ok_or("Die ERPNext-Sitzung ist abgelaufen. Bitte erneut im Browser anmelden.")?;
    let response = client(connection, None)?.exchange_refresh_token(&RefreshToken::new(refresh_token.clone()))
        .request_async(&http_client()?).await
        .map_err(|_| "Die ERPNext-Sitzung konnte nicht verlängert werden. Bitte bei Bedarf erneut im Browser anmelden.")?;
    let updated = StoredTokens::from_response(&response, Some(refresh_token));
    updated.save(connection).await?;
    Ok(updated.header())
}

#[tauri::command]
pub(crate) async fn connect_browser(
    app: tauri::AppHandle,
    connection: Connection,
    expected_user: Option<String>,
) -> Result<String, String> {
    let redirect = browser_redirect(&app)?;
    let client = client(&connection, Some(&redirect))?;
    let (challenge, verifier) = PkceCodeChallenge::new_random_sha256();
    let (url, state) = client
        .authorize_url(CsrfToken::new_random)
        .add_scope(Scope::new("all".to_owned()))
        .set_pkce_challenge(challenge)
        .url();
    #[cfg(desktop)]
    let code = tauri::async_runtime::spawn_blocking(move || {
        authorize_in_browser(url, state.secret().clone())
    })
    .await
    .map_err(|_| "Die Browser-Anmeldung konnte nicht gestartet werden.")??;
    #[cfg(mobile)]
    let code = authorize_in_mobile_browser(&app, url, &redirect, state.secret().clone()).await?;
    let response = client.exchange_code(AuthorizationCode::new(code)).set_pkce_verifier(verifier)
        .request_async(&http_client()?).await
        .map_err(|_| "ERPNext hat die Anmeldung nicht akzeptiert. Bitte OAuth-Client-ID und Rücksprungadresse prüfen.")?;
    let tokens = StoredTokens::from_response(&response, None);
    let user = logged_user(&connection, &tokens.header()).await?;
    if expected_user
        .as_ref()
        .is_some_and(|expected| expected != &user)
    {
        return Err("Im Browser ist ein anderer ERPNext-Benutzer angemeldet.".into());
    }
    let _guard = CREDENTIAL_LOCK.lock().await;
    tokens.save(&connection).await?;
    #[cfg(desktop)]
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
    Ok(user)
}

#[cfg(all(test, desktop))]
mod tests {
    use super::*;

    #[test]
    fn mobile_accepts_only_the_configured_https_app_link_with_the_current_state() {
        let expected = mobile_redirect("login.example.test").unwrap();
        assert!(mobile_redirect("malicious.example.test/path").is_err());
        assert!(mobile_redirect("login.example.test:8443").is_err());
        for incoming in [
            "http://login.example.test/oauth/callback?code=ok&state=session",
            "https://another.example.test/oauth/callback?code=ok&state=session",
            "https://login.example.test/oauth/other?code=ok&state=session",
            "https://login.example.test/oauth/callback?code=ok&state=old",
            "https://login.example.test/oauth/callback?code=ok&state=session#fragment",
        ] {
            assert!(parse_app_link(&Url::parse(incoming).unwrap(), &expected, "session").is_none());
        }
        let valid =
            Url::parse("https://login.example.test/oauth/callback?code=ok&state=session").unwrap();
        assert!(
            matches!(parse_app_link(&valid, &expected, "session"), Some(Callback::Code(code)) if code == "ok")
        );
    }

    #[test]
    fn domain_registration_requests_a_public_client_and_handles_a_disabled_endpoint() {
        let server = Server::http("127.0.0.1:0").unwrap();
        let base =
            Url::parse(&format!("http://{}", server.server_addr().to_ip().unwrap())).unwrap();
        let provider = std::thread::spawn(move || {
            for (status, reply) in [(201, r#"{"client_id":"test-public-client"}"#), (404, "{}")] {
                let mut request = server
                    .recv_timeout(Duration::from_secs(5))
                    .unwrap()
                    .unwrap();
                assert_eq!(request.method(), &Method::Post);
                assert_eq!(request.url(), REGISTRATION_PATH);
                let mut body = String::new();
                request.as_reader().read_to_string(&mut body).unwrap();
                let metadata: serde_json::Value = serde_json::from_str(&body).unwrap();
                assert_eq!(metadata["token_endpoint_auth_method"], "none");
                assert_eq!(metadata["redirect_uris"][0], CALLBACK);
                request
                    .respond(
                        Response::from_string(reply)
                            .with_status_code(status)
                            .with_header(
                                Header::from_bytes("Content-Type", "application/json").unwrap(),
                            ),
                    )
                    .unwrap();
            }
        });
        tauri::async_runtime::block_on(async {
            assert_eq!(
                request_registration(base.clone(), CALLBACK).await.unwrap(),
                "test-public-client"
            );
            let error = request_registration(base, CALLBACK).await.unwrap_err();
            assert!(error.contains("noch nicht eingerichtet"));
        });
        provider.join().unwrap();
    }

    #[test]
    fn loopback_ignores_invalid_requests_and_receives_the_browser_redirect() {
        let server = Server::http("127.0.0.1:0").unwrap();
        let base = format!("http://{}", server.server_addr().to_ip().unwrap());
        let callback = std::thread::spawn(move || {
            wait_for_callback(&server, "expected", Duration::from_secs(5))
        });
        tauri::async_runtime::block_on(async {
            let client = http_client().unwrap();
            let wrong = client
                .get(format!("{base}{CALLBACK_PATH}?code=wrong&state=wrong"))
                .send()
                .await
                .unwrap();
            assert_eq!(wrong.status(), 400);
            let accepted = client
                .get(format!("{base}{CALLBACK_PATH}?code=valid&state=expected"))
                .send()
                .await
                .unwrap();
            assert_eq!(accepted.status(), 200);
            assert_eq!(accepted.headers()["cache-control"], "no-store");
        });
        assert_eq!(callback.join().unwrap().unwrap(), "valid");
    }

    #[test]
    fn exchanges_a_code_with_pkce_and_refreshes_using_the_public_client_id() {
        let server = Server::http("127.0.0.1:0").unwrap();
        let connection = Connection {
            server: format!("http://{}", server.server_addr().to_ip().unwrap()),
            auth: Auth::Browser {
                client_id: "tockery-client".into(),
            },
        };
        let provider = std::thread::spawn(move || {
            for grant in ["authorization_code", "refresh_token"] {
                let mut request = server
                    .recv_timeout(Duration::from_secs(5))
                    .unwrap()
                    .unwrap();
                assert_eq!(
                    request.url(),
                    "/api/method/frappe.integrations.oauth2.get_token"
                );
                let mut body = String::new();
                request.as_reader().read_to_string(&mut body).unwrap();
                let fields: std::collections::HashMap<_, _> =
                    Url::parse(&format!("http://example.test/?{body}"))
                        .unwrap()
                        .query_pairs()
                        .into_owned()
                        .collect();
                assert_eq!(fields["client_id"], "tockery-client");
                assert_eq!(fields["grant_type"], grant);
                assert!(!fields.contains_key("client_secret"));
                if grant == "authorization_code" {
                    assert_eq!(fields["redirect_uri"], CALLBACK);
                    assert_eq!(fields["code"], "example-code");
                    assert!(!fields["code_verifier"].is_empty());
                } else {
                    assert_eq!(fields["refresh_token"], "refresh-example");
                }
                request.respond(Response::from_string(r#"{"access_token":"access-example","token_type":"Bearer","expires_in":3600,"refresh_token":"refresh-example"}"#)
                    .with_header(Header::from_bytes("Content-Type", "application/json").unwrap())).unwrap();
            }
        });
        tauri::async_runtime::block_on(async {
            let http = http_client().unwrap();
            let oauth = client(&connection, Some(CALLBACK)).unwrap();
            let (challenge, verifier) = PkceCodeChallenge::new_random_sha256();
            let (authorize, _) = oauth
                .authorize_url(CsrfToken::new_random)
                .set_pkce_challenge(challenge)
                .url();
            assert!(
                authorize
                    .query_pairs()
                    .any(|(key, value)| key == "code_challenge_method" && value == "S256")
            );
            let response = oauth
                .exchange_code(AuthorizationCode::new("example-code".into()))
                .set_pkce_verifier(verifier)
                .request_async(&http)
                .await
                .unwrap();
            assert_eq!(
                StoredTokens::from_response(&response, None).header(),
                "Bearer access-example"
            );
            let refreshed = oauth
                .exchange_refresh_token(response.refresh_token().unwrap())
                .request_async(&http)
                .await
                .unwrap();
            assert_eq!(refreshed.access_token().secret(), "access-example");
        });
        provider.join().unwrap();
    }

    #[test]
    fn only_a_matching_callback_can_complete_login() {
        for target in [
            "/oauth/callback?code=ok",
            "/oauth/callback?code=ok&state=wrong",
            "/oauth/callback?code=ok&state=expected&state=wrong",
            "/oauth/callback?code=&state=expected",
            "/oauth/callback?code=one&code=two&state=expected",
            "/different?code=ok&state=expected",
            "/oauth/callback?error=access_denied&state=wrong",
        ] {
            assert!(parse_callback(target, "expected").is_none());
        }
        assert!(
            matches!(parse_callback("/oauth/callback?code=a%2Bb&state=expected", "expected"), Some(Callback::Code(code)) if code == "a+b")
        );
        assert!(matches!(
            parse_callback(
                "/oauth/callback?error=access_denied&state=expected",
                "expected"
            ),
            Some(Callback::Denied)
        ));
    }
}
