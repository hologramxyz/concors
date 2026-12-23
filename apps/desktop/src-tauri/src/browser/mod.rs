//! Browser tabs are user-initiated, local to this window and isolated from agents.
//! A loopback preview stays on one origin. Web tabs may follow HTTPS links.
//! This limits document navigation. It is not a firewall for subresources or DNS.

use tauri::Url;
#[cfg(target_os = "macos")]
pub mod macos;

#[derive(Debug, PartialEq)]
enum Scope {
    Web,
    Preview(String),
}

const INVALID: &str = "Enter an HTTPS site or a local preview such as http://localhost:5173.";

fn address(input: &str) -> Result<(Url, Scope), &'static str> {
    if input.len() > 8192 || input.contains(['\\', '\n', '\r', '\t']) {
        return Err(INVALID);
    }
    let (_, rest) = input.split_once("://").ok_or(INVALID)?;
    let authority = rest.split(['/', '?', '#']).next().ok_or(INVALID)?;
    if authority.is_empty() || authority.contains(['@', '%']) {
        return Err(INVALID);
    }
    let url = Url::parse(input).map_err(|_| INVALID)?;
    let host = url.host_str().ok_or(INVALID)?;
    let scope = if matches!(host, "localhost" | "127.0.0.1" | "[::1]") {
        let port = url.port().filter(|p| *p >= 1024).ok_or(INVALID)?;
        if !matches!(url.scheme(), "http" | "https")
            || !authority.eq_ignore_ascii_case(&format!("{host}:{port}"))
        {
            return Err(INVALID);
        }
        Scope::Preview(url.origin().ascii_serialization())
    } else {
        // Exclude webview protocol aliases, single-label hosts and numeric IPs.
        let domain = url.domain().ok_or(INVALID)?;
        if url.scheme() != "https"
            || !domain.contains('.')
            || domain.ends_with(['.', '-'])
            || domain.ends_with(".localhost")
            || domain.ends_with(".local")
        {
            return Err(INVALID);
        }
        Scope::Web
    };
    Ok((url, scope))
}

impl Scope {
    fn permits(&self, input: &str) -> bool {
        address(input).is_ok_and(|(_, scope)| *self == scope)
    }
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub async fn browser_tab(
    window: tauri::WebviewWindow,
    id: String,
    action: macos::Action,
) -> Result<macos::Status, &'static str> {
    const UNAVAILABLE: &str = "Browser is unavailable in this window.";
    if window.label() != "main" {
        return Err(UNAVAILABLE);
    }
    let (tx, mut rx) = tauri::async_runtime::channel(1);
    let owner = window.clone();
    window
        .run_on_main_thread(move || {
            let result = owner.ns_view().map_err(|_| UNAVAILABLE).and_then(|parent| {
                // SAFETY: owner holds the window alive on AppKit's main thread.
                unsafe { macos::handle(parent, id, action) }
            });
            let _ = tx.try_send(result);
        })
        .map_err(|_| UNAVAILABLE)?;
    rx.recv().await.ok_or(UNAVAILABLE)?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn web_navigation_does_not_enter_the_app_or_a_preview() {
        let (_, scope) = address("https://example.org/").unwrap();
        assert!(scope.permits("https://docs.example.org/path?q=foo#part"));
        for url in [
            "http://example.org",
            "https://intranet",
            "https://127.0.0.1:8080/",
            "http://localhost:8080/",
            "https://ipc.localhost/",
            "https://tauri.localhost./",
            "https://mcpapp.localhost",
            "https://10.0.0.1",
            "https://[::ffff:7f00:1]",
        ] {
            assert!(!scope.permits(url), "{url}");
        }
    }

    #[test]
    fn local_previews_need_an_explicit_port_and_stay_on_that_origin() {
        for host in ["localhost", "127.0.0.1", "[::1]"] {
            let base = format!("http://{host}:5173");
            let (_, scope) = address(&base).unwrap();
            assert!(scope.permits(&format!("{base}/path#part")));
            assert!(!scope.permits(&format!("http://{host}:5174")));
            assert!(!scope.permits(&format!("https://{host}:5173")));
            assert!(!scope.permits("https://example.org"));
        }
    }

    #[test]
    fn deny_app_schemes_credentials_and_ambiguous_inputs() {
        for url in [
            "javascript:alert(1)",
            "file:///tmp/file",
            "data:text/html,hello",
            "tauri://localhost",
            "mcpapp://localhost/x",
            "ipc://localhost/test",
            "https://user:secret@example.org",
            "https://good.com@evil.com",
            "https://example.org\\@example.com",
            "https://%65xample.org",
            "http://127.1:3000",
            "http://2130706433:3000",
            "http://localhost",
            "http://localhost:22",
            "https://localhost",
            "https:///example.com",
            "https://example.com\n/",
            "https://[::1]",
            "https://localhost:0",
        ] {
            assert!(address(url).is_err(), "{url}");
        }
    }
}
