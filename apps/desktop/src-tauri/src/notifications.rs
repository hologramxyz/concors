//! Native delivery and click callbacks. Agent state and policy stay in TypeScript/the daemon.
//!
//! On macOS, an installed Concors both asks for permission and posts through
//! UNUserNotificationCenter. notify-rust posts through the deprecated NSUserNotificationCenter;
//! recent macOS versions drop those without an error, even for an app that is allowed to show
//! notifications. A refusal becomes an error the app can show instead of a notification that
//! silently never appears. Only `tauri dev`, which has no app bundle to post as, still goes through
//! notify-rust there.
use std::collections::HashMap;
use std::sync::{
    atomic::{AtomicBool, AtomicUsize, Ordering},
    Arc, Mutex,
};
use tauri::{Emitter, Manager};

const BLOCKED: &str = "macOS isn’t allowing Concors to show notifications. Turn on Allow notifications in System Settings → Notifications → Concors.";

#[derive(Default)]
pub struct Notifications {
    tickets: Mutex<HashMap<String, Arc<AtomicBool>>>,
    workers: Arc<AtomicUsize>,
}

#[cfg(target_os = "macos")]
impl Notifications {
    /// Remembers a notification whose click opens its conversation; false if it was already sent.
    fn track(&self, token: &str) -> Result<bool, String> {
        let mut tickets = self
            .tickets
            .lock()
            .map_err(|_| "Notification state unavailable")?;
        if tickets.contains_key(token) {
            return Ok(false);
        }
        tickets.insert(token.into(), Arc::new(AtomicBool::new(true)));
        Ok(true)
    }

    /// Forgets a notification, answering whether it could still open its conversation.
    fn take(&self, token: &str) -> bool {
        self.tickets
            .lock()
            .is_ok_and(|mut tickets| tickets.remove(token).is_some())
    }
}

/// Receives clicks on notifications. macOS needs this before the app finishes launching.
#[cfg(target_os = "macos")]
pub fn listen(app: &tauri::AppHandle) {
    platform::listen(app);
}

fn open_conversation(app: &tauri::AppHandle, token: &str) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
    let _ = app.emit("agent-notification-click", token);
}

/// Whether the operating system shows Concors notifications.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
// Only macOS can read the permission; elsewhere every answer is `Unknown`.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub enum Access {
    Allowed,
    /// Allowed, but delivered to Notification Center without a banner.
    Quiet,
    /// Turned off for Concors in the system settings.
    Blocked,
    /// The system has not asked yet; the first request shows its prompt.
    NotAsked,
    /// Linux, Windows and `tauri dev` cannot tell, so delivery is attempted.
    Unknown,
}

#[tauri::command]
pub async fn notification_access() -> Result<Access, String> {
    blocking(platform::access).await
}

#[tauri::command]
pub async fn request_notification_access() -> Result<Access, String> {
    blocking(platform::request).await?
}

#[tauri::command]
pub fn open_notification_settings(app: tauri::AppHandle) -> Result<(), String> {
    platform::open_settings(&app.config().identifier)
}

#[tauri::command]
pub fn dismiss_agent_notification(token: String, state: tauri::State<'_, Notifications>) {
    if let Ok(mut tickets) = state.tickets.lock() {
        if let Some(active) = tickets.remove(&token) {
            active.store(false, Ordering::SeqCst);
        }
    }
}

#[tauri::command]
pub async fn show_agent_notification(
    app: tauri::AppHandle,
    state: tauri::State<'_, Notifications>,
    token: String,
    title: String,
    body: String,
) -> Result<(), String> {
    if token.len() != 36 || title.len() > 200 || body.len() > 1000 {
        return Err("Invalid notification".into());
    }
    // Notifications are on by default, so the first one is what brings up the system prompt.
    let access = match blocking(platform::access).await? {
        Access::NotAsked => blocking(platform::request).await??,
        access => access,
    };
    match access {
        Access::Blocked => Err(BLOCKED.into()),
        Access::NotAsked => Err("macOS did not answer the notification permission request".into()),
        Access::Allowed | Access::Quiet | Access::Unknown => {
            #[cfg(target_os = "macos")]
            if platform::installed() {
                if !state.track(&token)? {
                    return Ok(());
                }
                let id = token.clone();
                let posted = blocking(move || platform::post(&id, &title, &body))
                    .await
                    .and_then(|posted| posted);
                if posted.is_err() {
                    state.take(&token);
                }
                return posted;
            }
            deliver(app, &state, token, title, body)
        }
    }
}

fn deliver(
    app: tauri::AppHandle,
    state: &Notifications,
    token: String,
    title: String,
    body: String,
) -> Result<(), String> {
    let mut tickets = state
        .tickets
        .lock()
        .map_err(|_| "Notification state unavailable")?;
    if tickets.contains_key(&token) {
        return Ok(());
    }
    if state.workers.load(Ordering::SeqCst) >= 32 {
        return Err("Too many pending native notifications".into());
    }
    let active = Arc::new(AtomicBool::new(true));
    tickets.insert(token.clone(), active.clone());
    let workers = state.workers.clone();
    workers.fetch_add(1, Ordering::SeqCst);
    std::thread::spawn(move || {
        let mut notification = notify_rust::Notification::new();
        // Escape body markup for freedesktop notification servers.
        #[cfg(target_os = "linux")]
        let body = body
            .replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;");
        notification
            .summary(&title)
            .body(&body)
            .appname("Concors")
            .action("default", "Open conversation")
            .timeout(8000);
        #[cfg(target_os = "linux")]
        notification.hint(notify_rust::Hint::SuppressSound(true));
        #[cfg(target_os = "macos")]
        let _ = notify_rust::set_application("com.apple.Terminal");
        #[cfg(target_os = "windows")]
        if !tauri::is_dev() {
            notification.app_id("dev.concors.desktop");
        }
        let shown = notification.show().and_then(|handle| {
            handle.wait_for_response(|response: &notify_rust::NotificationResponse| {
                let clicked = matches!(response, notify_rust::NotificationResponse::Default)
                    || matches!(response, notify_rust::NotificationResponse::Action(action) if action == "default");
                if clicked && active.load(Ordering::SeqCst) {
                    open_conversation(&app, &token);
                }
            })
        });
        if let Err(error) = shown {
            log::warn!("Native notification failed: {error}");
        }
        if let Ok(mut tickets) = app.state::<Notifications>().tickets.lock() {
            tickets.remove(&token);
        }
        workers.fetch_sub(1, Ordering::SeqCst);
    });
    Ok(())
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| error.to_string())
}

#[cfg(target_os = "macos")]
mod platform {
    use super::{open_conversation, Access, Notifications};
    use block2::{DynBlock, RcBlock};
    use objc2::{
        define_class, msg_send,
        rc::Retained,
        runtime::{Bool, NSObject, NSObjectProtocol, ProtocolObject},
        AnyThread, DefinedClass,
    };
    use objc2_foundation::{NSBundle, NSError, NSString};
    use objc2_user_notifications::{
        UNAlertStyle, UNAuthorizationOptions, UNAuthorizationStatus, UNMutableNotificationContent,
        UNNotification, UNNotificationDefaultActionIdentifier, UNNotificationPresentationOptions,
        UNNotificationRequest, UNNotificationResponse, UNNotificationSettings,
        UNUserNotificationCenter, UNUserNotificationCenterDelegate,
    };
    use std::{ptr::NonNull, sync::mpsc, time::Duration};
    use tauri::Manager;

    /// Whether this runs from an app bundle. currentNotificationCenter raises outside one, which is
    /// how `tauri dev` runs.
    pub fn installed() -> bool {
        !tauri::is_dev()
            && NSBundle::mainBundle()
                .bundlePath()
                .to_string()
                .ends_with(".app")
    }

    fn center() -> Option<Retained<UNUserNotificationCenter>> {
        installed().then(UNUserNotificationCenter::currentNotificationCenter)
    }

    define_class!(
        // SAFETY: NSObject has no subclassing requirements, and the class does not implement Drop.
        #[unsafe(super(NSObject))]
        #[name = "ConcorsNotificationDelegate"]
        #[ivars = tauri::AppHandle]
        struct Delegate;

        unsafe impl NSObjectProtocol for Delegate {}

        unsafe impl UNUserNotificationCenterDelegate for Delegate {
            // Without this, macOS shows nothing while Concors is in front. The app itself already
            // leaves out notices for the conversation being viewed.
            #[unsafe(method(userNotificationCenter:willPresentNotification:withCompletionHandler:))]
            fn will_present(
                &self,
                _center: &UNUserNotificationCenter,
                _notification: &UNNotification,
                done: &DynBlock<dyn Fn(UNNotificationPresentationOptions)>,
            ) {
                done.call((UNNotificationPresentationOptions::Banner
                    | UNNotificationPresentationOptions::List,));
            }

            #[unsafe(method(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:))]
            fn did_receive(
                &self,
                _center: &UNUserNotificationCenter,
                response: &UNNotificationResponse,
                done: &DynBlock<dyn Fn()>,
            ) {
                // SAFETY: a constant the framework defines.
                let clicked = *response.actionIdentifier()
                    == *unsafe { UNNotificationDefaultActionIdentifier };
                let token = response.notification().request().identifier().to_string();
                let app = self.ivars();
                if clicked && app.state::<Notifications>().take(&token) {
                    open_conversation(app, &token);
                }
                done.call(());
            }
        }
    );

    pub fn listen(app: &tauri::AppHandle) {
        let Some(center) = center() else { return };
        let delegate = Delegate::alloc().set_ivars(app.clone());
        // SAFETY: NSObject's init takes no arguments and returns the initialized object.
        let delegate: Retained<Delegate> = unsafe { msg_send![super(delegate), init] };
        center.setDelegate(Some(ProtocolObject::from_ref(&*delegate)));
        // The center only keeps a weak reference, and clicks can arrive for as long as Concors runs.
        std::mem::forget(delegate);
    }

    /// Posts a notification, answering once macOS has accepted or refused it.
    pub fn post(token: &str, title: &str, body: &str) -> Result<(), String> {
        let center = center().ok_or("Concors is not running from an app bundle")?;
        let content = UNMutableNotificationContent::new();
        content.setTitle(&NSString::from_str(title));
        content.setBody(&NSString::from_str(body));
        let request = UNNotificationRequest::requestWithIdentifier_content_trigger(
            &NSString::from_str(token),
            &content,
            None,
        );
        let (sender, receiver) = mpsc::channel();
        let handler = RcBlock::new(move |error: *mut NSError| {
            // SAFETY: the error is either null or valid for the duration of the call.
            let error =
                unsafe { error.as_ref() }.map(|error| error.localizedDescription().to_string());
            let _ = sender.send(error);
        });
        center.addNotificationRequest_withCompletionHandler(&request, Some(&handler));
        match receiver.recv_timeout(Duration::from_secs(5)) {
            Ok(None) => Ok(()),
            Ok(Some(error)) => Err(format!("macOS did not show the notification: {error}")),
            Err(_) => Err("macOS did not answer the notification request".into()),
        }
    }

    pub fn access() -> Access {
        let Some(center) = center() else {
            return Access::Unknown;
        };
        let (sender, receiver) = mpsc::channel();
        let handler = RcBlock::new(move |settings: NonNull<UNNotificationSettings>| {
            // SAFETY: the system passes a valid settings object for the duration of the call.
            let settings = unsafe { settings.as_ref() };
            let _ = sender.send(classify(
                settings.authorizationStatus(),
                settings.alertStyle(),
            ));
        });
        center.getNotificationSettingsWithCompletionHandler(&handler);
        receiver
            .recv_timeout(Duration::from_secs(5))
            .unwrap_or(Access::Unknown)
    }

    pub fn request() -> Result<Access, String> {
        let Some(center) = center() else {
            return Ok(Access::Unknown);
        };
        let (sender, receiver) = mpsc::channel();
        let handler = RcBlock::new(move |_granted: Bool, error: *mut NSError| {
            // SAFETY: the error is either null or valid for the duration of the call.
            let error =
                unsafe { error.as_ref() }.map(|error| error.localizedDescription().to_string());
            let _ = sender.send(error);
        });
        center.requestAuthorizationWithOptions_completionHandler(
            UNAuthorizationOptions::Alert,
            &handler,
        );
        // The prompt waits for the person, so this allows far longer than reading the settings.
        match receiver.recv_timeout(Duration::from_secs(600)) {
            Ok(Some(error)) => Err(format!(
                "macOS could not ask to allow notifications: {error}"
            )),
            _ => Ok(access()),
        }
    }

    pub fn open_settings(identifier: &str) -> Result<(), String> {
        let url = format!(
            "x-apple.systempreferences:com.apple.Notifications-Settings.extension?id={identifier}"
        );
        let status = std::process::Command::new("open")
            .arg(url)
            .status()
            .map_err(|error| error.to_string())?;
        if status.success() {
            Ok(())
        } else {
            Err("Could not open System Settings".into())
        }
    }

    fn classify(status: UNAuthorizationStatus, style: UNAlertStyle) -> Access {
        match status {
            UNAuthorizationStatus::NotDetermined => Access::NotAsked,
            UNAuthorizationStatus::Denied => Access::Blocked,
            UNAuthorizationStatus::Provisional => Access::Quiet,
            _ if style == UNAlertStyle::None => Access::Quiet,
            _ => Access::Allowed,
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn classifies_system_settings() {
            use UNAlertStyle as Style;
            use UNAuthorizationStatus as Status;
            assert_eq!(
                classify(Status::NotDetermined, Style::None),
                Access::NotAsked
            );
            assert_eq!(classify(Status::Denied, Style::Banner), Access::Blocked);
            assert_eq!(classify(Status::Authorized, Style::Banner), Access::Allowed);
            assert_eq!(classify(Status::Authorized, Style::Alert), Access::Allowed);
            // "Allow notifications" on with the banner style set to None never shows anything.
            assert_eq!(classify(Status::Authorized, Style::None), Access::Quiet);
            assert_eq!(classify(Status::Provisional, Style::Banner), Access::Quiet);
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod platform {
    use super::Access;

    pub fn access() -> Access {
        Access::Unknown
    }

    pub fn request() -> Result<Access, String> {
        Ok(Access::Unknown)
    }

    pub fn open_settings(_identifier: &str) -> Result<(), String> {
        Err("Open your system’s notification settings to allow Concors.".into())
    }
}
