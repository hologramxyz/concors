//! Serves MCP Apps cards (an MCP server's `ui://` HTML) from their own `mcpapp:` scheme.
//!
//! A card cannot run inside the app's own document: an inline frame would inherit the app's
//! content policy, which allows no inline script. Each card is instead held here under a random
//! id and served with the policy the UI built from what its server declared, and the UI frames
//! it with `sandbox="allow-scripts"`, so it runs in an opaque origin that can reach neither the
//! app nor the IPC bridge. It talks to the app only through `postMessage`.

use std::collections::HashMap;
use std::sync::Mutex;
use tauri::http::{header, Response, StatusCode};
use tauri::{AppHandle, Manager, Runtime, State};

pub const SCHEME: &str = "mcpapp";

/// The most cards held at once; opening one past it drops the oldest, whose frame is long gone.
const LIMIT: usize = 64;

struct Page {
    html: String,
    csp: String,
}

#[derive(Default)]
pub struct McpApps {
    pages: Mutex<(HashMap<String, Page>, Vec<String>)>,
}

fn new_id() -> Result<String, String> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// Holds a card's page and returns the id to frame it under (`mcpapp://localhost/<id>`).
#[tauri::command]
pub fn mcp_app_open(apps: State<'_, McpApps>, html: String, csp: String) -> Result<String, String> {
    let id = new_id()?;
    let mut guard = apps.pages.lock().map_err(|e| e.to_string())?;
    let (pages, order) = &mut *guard;
    while order.len() >= LIMIT {
        let oldest = order.remove(0);
        pages.remove(&oldest);
    }
    pages.insert(id.clone(), Page { html, csp });
    order.push(id.clone());
    Ok(id)
}

/// Lets go of a card whose frame was removed.
#[tauri::command]
pub fn mcp_app_close(apps: State<'_, McpApps>, id: String) {
    if let Ok(mut guard) = apps.pages.lock() {
        let (pages, order) = &mut *guard;
        pages.remove(&id);
        order.retain(|held| held != &id);
    }
}

/// The id a request names: the first path segment, whatever form the platform gives the URL.
fn requested_id(path: &str) -> &str {
    path.trim_start_matches('/')
        .split(['/', '?', '#'])
        .next()
        .unwrap_or("")
}

pub fn serve<R: Runtime>(app: &AppHandle<R>, path: &str) -> Response<Vec<u8>> {
    let id = requested_id(path);
    let page = app.state::<McpApps>().pages.lock().ok().and_then(|guard| {
        guard
            .0
            .get(id)
            .map(|page| (page.html.clone().into_bytes(), page.csp.clone()))
    });
    match page {
        Some((body, csp)) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
            .header(header::CONTENT_SECURITY_POLICY, csp)
            .header(header::CACHE_CONTROL, "no-store")
            .header("Referrer-Policy", "no-referrer")
            .body(body),
        None => Response::builder()
            .status(StatusCode::NOT_FOUND)
            .body(Vec::new()),
    }
    .unwrap_or_else(|_| Response::new(Vec::new()))
}

#[cfg(test)]
mod tests {
    use super::requested_id;

    #[test]
    fn reads_the_id_from_any_url_form() {
        assert_eq!(requested_id("/abc123"), "abc123");
        assert_eq!(requested_id("/abc123/"), "abc123");
        assert_eq!(requested_id("/abc123?x=1"), "abc123");
        assert_eq!(requested_id(""), "");
    }
}
