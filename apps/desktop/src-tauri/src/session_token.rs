//! The account session token, kept in the operating system's credential store: the Keychain on
//! macOS, Credential Manager on Windows and the Secret Service (GNOME Keyring, KWallet) on Linux.
//!
//! The webview's storage is a file any process running as the user can read; the credential store
//! is meant for exactly this kind of secret. This module only reads, writes and deletes the one
//! entry. Choosing between it and webview storage, and moving an older token over, is the
//! frontend's job (`src/auth/token-store.ts`), so a computer without a credential store (Linux with
//! no Secret Service running) still signs in: every command here then fails with a message, and the
//! frontend keeps the token where it always did.

use keyring::{Entry, Error};
use tauri::AppHandle;

/// The entry's user name. Its service is the app identifier, so builds with another identifier
/// never read this one's session.
const ACCOUNT: &str = "session-token";

/// The saved token, or `None` when there is none.
#[tauri::command]
pub async fn session_token(app: AppHandle) -> Result<Option<String>, String> {
    let service = app.config().identifier.clone();
    blocking(move || read(Entry::new(&service, ACCOUNT)?.get_password())).await
}

/// Saves `token`, replacing any saved one, or deletes the saved one when `token` is `None`.
#[tauri::command]
pub async fn store_session_token(app: AppHandle, token: Option<String>) -> Result<(), String> {
    let service = app.config().identifier.clone();
    blocking(move || {
        let entry = Entry::new(&service, ACCOUNT)?;
        match token {
            Some(token) => entry.set_password(&token),
            None => deleted(entry.delete_credential()),
        }
    })
    .await
}

/// The store can block, waiting on D-Bus or for the person to unlock their keyring, so it never
/// runs on the async runtime's threads.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, Error> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| e.to_string())?
        .map_err(describe)
}

/// No entry is not an error when reading: nobody has signed in on this computer yet.
fn read(result: Result<String, Error>) -> Result<Option<String>, Error> {
    match result {
        Ok(token) => Ok(Some(token)),
        Err(Error::NoEntry) => Ok(None),
        Err(error) => Err(error),
    }
}

/// Deleting what is already gone is what signing out wanted.
fn deleted(result: Result<(), Error>) -> Result<(), Error> {
    match result {
        Err(Error::NoEntry) => Ok(()),
        other => other,
    }
}

/// Worded for the log and the developer console; the frontend falls back on any of them.
fn describe(error: Error) -> String {
    match error {
        Error::NoDefaultStore => "No credential store is available on this computer".to_string(),
        Error::NoStorageAccess(error) => {
            format!("The credential store is locked or refused access: {error}")
        }
        error => format!("The credential store failed: {error}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_missing_entry_reads_as_no_token() {
        assert_eq!(read(Err(Error::NoEntry)).unwrap(), None);
        assert_eq!(read(Ok("tok".into())).unwrap(), Some("tok".into()));
        assert!(matches!(
            read(Err(Error::NoDefaultStore)),
            Err(Error::NoDefaultStore)
        ));
    }

    #[test]
    fn deleting_a_missing_entry_succeeds() {
        assert!(deleted(Err(Error::NoEntry)).is_ok());
        assert!(deleted(Ok(())).is_ok());
        assert!(deleted(Err(Error::NoDefaultStore)).is_err());
    }

    #[test]
    fn failures_say_what_went_wrong() {
        assert_eq!(
            describe(Error::NoDefaultStore),
            "No credential store is available on this computer"
        );
        assert!(describe(Error::BadEncoding(vec![0xff])).starts_with("The credential store failed"));
    }

    /// Round-trips through this computer's real credential store under a throwaway service name.
    /// Ignored by default, since CI runners and headless machines have no unlocked store; on Linux
    /// run it inside `dbus-run-session` with an unlocked `gnome-keyring-daemon`.
    #[test]
    #[ignore]
    fn round_trips_through_the_system_store() {
        let service = format!("dev.concors.desktop.test-{}", std::process::id());
        let entry = Entry::new(&service, ACCOUNT).unwrap();
        assert_eq!(read(entry.get_password()).unwrap(), None);
        entry.set_password("first").unwrap();
        entry.set_password("second").unwrap();
        assert_eq!(read(entry.get_password()).unwrap(), Some("second".into()));
        deleted(entry.delete_credential()).unwrap();
        deleted(entry.delete_credential()).unwrap();
        assert_eq!(read(entry.get_password()).unwrap(), None);
    }
}
