//! Opens a web page from the agent's machine in the person's default browser. The UI packs the
//! page and the files it loads beside it into one HTML file (`src/files/html-page.ts`) and hands
//! it over as the raw request body; it is written to the app's cache and opened from there, so
//! the page runs in a real browser rather than under the app's own content policy.

use std::fs;
use std::path::Path;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

use crate::downloads::{file_name, percent_decode};

/// Pages opened longer ago than this are cleared out the next time one opens.
const KEEP: Duration = Duration::from_secs(24 * 60 * 60);

/// The name the page is saved under: the file's own, always ending in `.html` so the system
/// hands it to the browser.
fn page_name(requested: &str) -> String {
    let name = file_name(requested);
    let lower = name.to_ascii_lowercase();
    if lower.ends_with(".html") || lower.ends_with(".htm") {
        name
    } else {
        format!("{name}.html")
    }
}

/// Removes page folders older than `KEEP`; anything it cannot read or remove is left alone.
fn clear_old(root: &Path, now: SystemTime) {
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        let old = entry
            .metadata()
            .and_then(|meta| meta.modified())
            .ok()
            .and_then(|modified| now.duration_since(modified).ok())
            .is_some_and(|age| age > KEEP);
        if old {
            let _ = fs::remove_dir_all(entry.path());
        }
    }
}

#[tauri::command]
pub async fn open_page(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("The page arrived in an unexpected format.".into());
    };
    let requested = request
        .headers()
        .get("x-file-name")
        .and_then(|value| value.to_str().ok())
        .map(percent_decode)
        .unwrap_or_default();
    let root = app
        .path()
        .app_cache_dir()
        .map_err(|_| "Could not find a folder to open the page from.".to_string())?
        .join("pages");
    let now = SystemTime::now();
    clear_old(&root, now);
    // A folder per opening keeps the page's own name in the browser's tab and title bar.
    let stamp = now
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let folder = root.join(format!("{stamp:x}"));
    fs::create_dir_all(&folder).map_err(|error| format!("Could not save the page: {error}"))?;
    let path = folder.join(page_name(&requested));
    fs::write(&path, bytes).map_err(|error| format!("Could not save the page: {error}"))?;
    app.opener()
        .open_path(path.display().to_string(), None::<&str>)
        .map_err(|error| format!("Could not open the page in your browser: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_the_page_so_the_browser_opens_it() {
        assert_eq!(page_name("report.html"), "report.html");
        assert_eq!(page_name("Index.HTM"), "Index.HTM");
        assert_eq!(page_name("../../site/index.html"), "index.html");
        assert_eq!(page_name("notes"), "notes.html");
        assert_eq!(page_name(""), "download.html");
    }

    #[test]
    fn clears_pages_opened_long_ago_and_keeps_recent_ones() {
        let root = std::env::temp_dir().join(format!("concors-pages-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("recent")).unwrap();
        clear_old(&root, SystemTime::now() + KEEP + Duration::from_secs(60));
        assert!(!root.join("recent").exists());
        fs::create_dir_all(root.join("recent")).unwrap();
        clear_old(&root, SystemTime::now());
        assert!(root.join("recent").exists());
        fs::remove_dir_all(&root).unwrap();
    }
}
