//! Native shell of the Concors desktop app.
//!
//! This crate is deliberately thin. It owns only what genuinely needs to be native:
//!
//! - application lifecycle and window integration, including microphone access for dictation
//! - starting/stopping the bundled `concors-daemon` process
//! - (later) notifications, auto-updates, secure local storage
//!
//! Everything else — including all communication with the daemon — happens in the web frontend
//! over the Concors protocol. No product or agent-orchestration logic belongs here.

#[cfg(any(target_os = "macos", test))]
mod browser;
mod daemon;
mod downloads;
mod mcp_apps;
#[cfg(target_os = "macos")]
mod menu;
mod microphone;
mod notifications;
mod pages;
mod sign_in;
mod sound;
mod ssh_key;
mod title_bar;
mod update;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();

    tauri::Builder::default()
        // Opens links (Stripe Checkout, invoices) in the system browser instead of the webview.
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        // The system's folder window for Open folder; only `dialog:allow-open` is granted.
        .plugin(tauri_plugin_dialog::init())
        // Size, position and maximized state only: Linux keeps its own decorations setting.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::SIZE
                        | tauri_plugin_window_state::StateFlags::POSITION
                        | tauri_plugin_window_state::StateFlags::MAXIMIZED,
                )
                .build(),
        )
        .manage(daemon::LocalDaemon::default())
        .manage(notifications::Notifications::default())
        .manage(sign_in::SignInListener::default())
        .manage(mcp_apps::McpApps::default())
        // MCP Apps cards, each served under its own content policy (see `mcp_apps.rs`).
        .register_uri_scheme_protocol(mcp_apps::SCHEME, |ctx, request| {
            mcp_apps::serve(ctx.app_handle(), request.uri().path())
        })
        .on_page_load(|_view, _payload| {
            // A hard reload bypasses React's normal tab cleanup.
            #[cfg(target_os = "macos")]
            if _view.label() == "main"
                && matches!(_payload.event(), tauri::webview::PageLoadEvent::Started)
            {
                let _ = _view.run_on_main_thread(browser::macos::clear);
            }
        })
        .setup(|app| {
            for window in app.webview_windows().values() {
                microphone::allow(window);
            }
            #[cfg(target_os = "macos")]
            notifications::listen(app.handle());
            // ⌘W closes the active tab, not the app's one window.
            #[cfg(target_os = "macos")]
            {
                app.set_menu(menu::build(app.handle())?)?;
                app.on_menu_event(menu::handle);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            #[cfg(target_os = "macos")]
            browser::browser_tab,
            notifications::show_agent_notification,
            notifications::dismiss_agent_notification,
            notifications::notification_access,
            notifications::request_notification_access,
            notifications::open_notification_settings,
            sound::play_agent_sound,
            sound::play_custom_sound,
            daemon::local_daemon_status,
            daemon::start_local_daemon,
            daemon::stop_local_daemon,
            sign_in::start_sign_in_listener,
            sign_in::cancel_sign_in_listener,
            ssh_key::device_ssh_key,
            update::app_installation,
            update::install_app_update,
            downloads::save_download,
            pages::open_page,
            mcp_apps::mcp_app_open,
            mcp_apps::mcp_app_close,
            title_bar::title_bar_double_click,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Concors")
        .run(|app, event| {
            // Close our gateway; the detached host preserves terminal sessions for the next launch.
            if let tauri::RunEvent::Exit = event {
                app.state::<daemon::LocalDaemon>().shutdown();
            }
        });
}
