//! Starts the runtime shipped in the desktop bundle and reports its actual listening port.
//! Only the gateway belongs to the window; the detached session host preserves terminals on exit.

use std::ffi::{OsStr, OsString};
use std::fs::{self, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{mpsc, Mutex};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Manager, State};

/// How long the gateway gets to print its readiness line before it is stopped.
///
/// The gateway itself waits up to 20 s for its session host (`ensureSessionHost`), and only then
/// starts listening. A cold Windows launch starts two Node processes from a just-installed bundle,
/// which antivirus scanning slows further, and was measured taking 20 s for the host alone. A
/// shorter budget stops the gateway mid-start on every attempt, so a fresh install never opens.
const STARTUP_TIMEOUT: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum LocalDaemonStatus {
    NotBundled,
    Stopped,
    /// `token` is the secret the gateway was started with; it refuses connections without it.
    Running {
        pid: u32,
        port: u16,
        token: String,
    },
}

struct RunningDaemon {
    child: Child,
    port: u16,
    token: String,
    /// Identity this gateway was started for; a different one needs its own data partition.
    profile: Profile,
}

/// Control-plane origin plus signed-in user id. Selects the daemon's data directory; it is a
/// partition key, not a credential (the gateway's own token is, see [`new_token`]).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Profile {
    origin: String,
    user: String,
}

#[derive(Default)]
pub struct LocalDaemon {
    child: Mutex<Option<RunningDaemon>>,
}

impl LocalDaemon {
    fn running(child: &mut Option<RunningDaemon>) -> Option<LocalDaemonStatus> {
        let process = child.as_mut()?;
        match process.child.try_wait() {
            Ok(None) => Some(LocalDaemonStatus::Running {
                pid: process.child.id(),
                port: process.port,
                token: process.token.clone(),
            }),
            result => {
                log::info!("local gateway exited: {result:?}");
                *child = None;
                None
            }
        }
    }

    fn start(&self, app: &AppHandle, profile: Profile) -> Result<LocalDaemonStatus, String> {
        let mut child = self.child.lock().map_err(|e| e.to_string())?;
        if let Some(status) = Self::running(&mut child) {
            // Reuse the gateway only while it serves the account that is signed in now.
            if child.as_ref().is_some_and(|d| d.profile == profile) {
                return Ok(status);
            }
            if let Some(mut previous) = child.take() {
                let _ = previous.child.kill();
                let _ = previous.child.wait();
            }
        }
        let Some(runtime) = bundled_runtime(app) else {
            return Ok(LocalDaemonStatus::NotBundled);
        };
        let logs = app.path().app_log_dir().map_err(|e| e.to_string())?;
        fs::create_dir_all(&logs).map_err(|e| e.to_string())?;
        let log_path = logs.join("local-daemon.log");
        let data_dir = separate_data_dir(
            cfg!(debug_assertions),
            app.path().home_dir().ok(),
            std::env::var_os("CONCORS_DATA_DIR").is_some(),
        );
        let running = launch(
            &runtime,
            &log_path,
            &profile,
            data_dir.as_deref(),
            STARTUP_TIMEOUT,
        )?;
        let status = LocalDaemonStatus::Running {
            pid: running.child.id(),
            port: running.port,
            token: running.token.clone(),
        };
        *child = Some(running);
        Ok(status)
    }

    pub fn shutdown(&self) {
        if let Ok(mut child) = self.child.lock() {
            if let Some(mut process) = child.take() {
                // Killing this gateway only detaches clients; its persistent host owns the PTYs.
                let _ = process.child.kill();
                let _ = process.child.wait();
            }
        }
    }
}

/// A fresh secret for each gateway. The gateway listens on loopback, which every account on the
/// computer can reach, so it accepts only clients that present this; only this app knows it.
fn new_token() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes)
        .map_err(|e| format!("Could not create a local access token: {e}"))?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

fn ready_port(line: &str) -> Option<u16> {
    if !line.starts_with("concors-daemon ") {
        return None;
    }
    let (_, address) = line.split_once(" ready at http://127.0.0.1:")?;
    address.trim().parse::<u16>().ok().filter(|port| *port > 0)
}

/// Where a debug build keeps its data, so it never shares a folder with an installed copy.
///
/// Two builds on one data folder stop each other's session host, because each replaces a host of
/// any other build. Only a debug build moves: a release build answers `None` and the daemon uses
/// its usual folder. A folder chosen explicitly through `CONCORS_DATA_DIR` still wins.
fn separate_data_dir(debug: bool, home: Option<PathBuf>, configured: bool) -> Option<PathBuf> {
    if !debug || configured {
        return None;
    }
    Some(home?.join(".concors-dev"))
}

fn launch(
    runtime: &Runtime,
    log_path: &Path,
    profile: &Profile,
    data_dir: Option<&Path>,
    timeout: Duration,
) -> Result<RunningDaemon, String> {
    let mut output = OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_path)
        .map_err(|e| e.to_string())?;
    let stderr = output.try_clone().map_err(|e| e.to_string())?;
    let token = new_token()?;
    let mut command = Command::new(&runtime.program);
    command.args(&runtime.script);
    #[cfg(windows)]
    {
        // The app is a GUI program, so a console program it starts gets a console window of its
        // own, open for as long as the runtime runs. The runtime's output goes to the log anyway.
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    for (name, value) in appimage_overrides() {
        match value {
            Some(value) => command.env(name, value),
            None => command.env_remove(name),
        };
    }
    if let Some(directory) = data_dir {
        command.env("CONCORS_DATA_DIR", directory);
    }
    let mut child = command
        .args([
            "serve",
            "--host",
            "127.0.0.1",
            "--port",
            "0",
            "--log-level",
            "info",
        ])
        // A desktop process must never inherit a managed VPS binding/configuration.
        .env_remove("CONCORS_DAEMON_MANAGED_CONFIG")
        .env("CONCORS_PROFILE_ORIGIN", &profile.origin)
        .env("CONCORS_PROFILE_USER", &profile.user)
        // Read once by the gateway and removed from its environment, so nothing it starts sees it.
        .env("CONCORS_LOCAL_TOKEN", &token)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(stderr)
        .spawn()
        .map_err(|e| format!("Could not start local runtime: {e}"))?;
    let stdout = child
        .stdout
        .take()
        .ok_or("Local runtime output is unavailable")?;
    let (send, receive) = mpsc::sync_channel(1);
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            let _ = writeln!(output, "{line}");
            if let Some(port) = ready_port(&line) {
                let _ = send.try_send(port);
            }
        }
    });
    // The gateway prints readiness only after both its listener and persistent host are ready.
    match receive.recv_timeout(timeout) {
        Ok(port) if matches!(child.try_wait(), Ok(None)) => Ok(RunningDaemon {
            child,
            port,
            token,
            profile: profile.clone(),
        }),
        _ => {
            let _ = child.kill();
            let _ = child.wait();
            Err(format!(
                "Local runtime did not become ready. See {}",
                log_path.display()
            ))
        }
    }
}

/// Set by the AppImage runtime and its launch scripts without pointing anywhere, so they cannot be
/// recognised by their value: which image is running, and the GTK and Python settings the image's
/// own libraries need. Each overwrote whatever the person had, so there is nothing to restore.
const APPIMAGE_ONLY: &[&str] = &[
    "APPDIR",
    "APPIMAGE",
    "ARGV0",
    "OWD",
    "GDK_BACKEND",
    "GTK_THEME",
    "PYTHONDONTWRITEBYTECODE",
];

/// The environment changes that give the daemon the person's environment rather than the image's.
///
/// An AppImage's launch scripts point library, Python, GTK and GStreamer search paths into the
/// image so the app finds what it bundles. The daemon needs none of it, and every terminal and
/// agent it starts would inherit it: `PYTHONHOME` alone breaks every Python in every terminal, and
/// `LD_LIBRARY_PATH` hands system programs the image's libraries. So entries inside `appdir` are
/// dropped from each variable, a variable left with nothing is removed, and the ones the image set
/// outright ([`APPIMAGE_ONLY`]) are removed too. Returns `(name, None)` for a removal.
pub fn appimage_environment(
    variables: impl IntoIterator<Item = (OsString, OsString)>,
    appdir: &Path,
) -> Vec<(OsString, Option<OsString>)> {
    let mut changes = Vec::new();
    for (name, value) in variables {
        if APPIMAGE_ONLY.iter().any(|only| OsStr::new(only) == name) {
            changes.push((name, None));
            continue;
        }
        let Some(text) = value.to_str() else { continue };
        let entries: Vec<&str> = text.split(':').collect();
        if !entries
            .iter()
            .any(|entry| !entry.is_empty() && Path::new(entry).starts_with(appdir))
        {
            continue;
        }
        let kept: Vec<&str> = entries
            .into_iter()
            .filter(|entry| !entry.is_empty() && !Path::new(entry).starts_with(appdir))
            .collect();
        let replacement = (!kept.is_empty()).then(|| OsString::from(kept.join(":")));
        changes.push((name, replacement));
    }
    changes
}

/// [`appimage_environment`] for this process, when it is running from an AppImage.
fn appimage_overrides() -> Vec<(OsString, Option<OsString>)> {
    let (Ok(executable), Some(appdir)) = (std::env::current_exe(), std::env::var_os("APPDIR"))
    else {
        return Vec::new();
    };
    let appimage = std::env::var_os("APPIMAGE");
    if crate::update::running_appimage(&executable, appimage.as_deref(), Some(&appdir)).is_none() {
        return Vec::new();
    }
    appimage_environment(std::env::vars_os(), Path::new(&appdir))
}

/// How to start the bundled runtime: a program, and the script it runs, when it needs one.
#[derive(Debug, PartialEq, Eq)]
struct Runtime {
    program: PathBuf,
    script: Option<PathBuf>,
}

/// Removes the Windows verbatim prefix (`\\?\`) that Tauri's `resource_dir()` returns on Windows.
///
/// Node.js's `fs.realpathSync` fails with `EISDIR: lstat 'C:'` when its entry script is passed as
/// a verbatim drive path (`\\?\C:\...`), crashing the bundled daemon before it can start.
fn strip_windows_verbatim_prefix(path: &Path) -> PathBuf {
    let Some(raw) = path.to_str() else {
        return path.to_path_buf();
    };
    let Some(rest) = raw.strip_prefix(r"\\?\") else {
        return path.to_path_buf();
    };
    if rest
        .get(..4)
        .is_some_and(|prefix| prefix.eq_ignore_ascii_case(r"UNC\"))
        && rest.len() > 4
    {
        return PathBuf::from(format!(r"\\{}", &rest[4..]));
    }
    let bytes = rest.as_bytes();
    if bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'\\' || bytes[2] == b'/')
    {
        return PathBuf::from(rest);
    }
    path.to_path_buf()
}

/// The runtime inside a resource directory. Unix bundles start through `bin/concors-daemon`, a
/// shell script; Windows cannot run one, and a `.cmd` wrapper would sit between the app and Node,
/// so stopping the gateway would stop only the wrapper. There the app runs the bundled Node itself.
fn runtime_in(resources: &Path, windows: bool) -> Option<Runtime> {
    let resources = if windows {
        strip_windows_verbatim_prefix(resources)
    } else {
        resources.to_path_buf()
    };
    let daemon = resources.join("daemon");
    let runtime = if windows {
        Runtime {
            program: daemon.join("bin").join("node.exe"),
            script: Some(daemon.join("lib").join("cli.js")),
        }
    } else {
        Runtime {
            program: daemon.join("bin").join("concors-daemon"),
            script: None,
        }
    };
    let complete = runtime.program.is_file() && runtime.script.as_deref().is_none_or(Path::is_file);
    complete.then_some(runtime)
}

fn bundled_runtime(app: &AppHandle) -> Option<Runtime> {
    if let Some(runtime) = runtime_in(&app.path().resource_dir().ok()?, cfg!(windows)) {
        return Some(runtime);
    }
    // Older development setups placed a standalone sidecar alongside the app executable.
    let executable = std::env::current_exe().ok()?;
    let legacy = executable.parent()?.join(if cfg!(windows) {
        "concors-daemon.exe"
    } else {
        "concors-daemon"
    });
    legacy.is_file().then_some(Runtime {
        program: legacy,
        script: None,
    })
}

#[tauri::command]
pub fn local_daemon_status(
    app: AppHandle,
    daemon: State<'_, LocalDaemon>,
) -> Result<LocalDaemonStatus, String> {
    let mut child = daemon.child.lock().map_err(|e| e.to_string())?;
    Ok(LocalDaemon::running(&mut child).unwrap_or_else(|| {
        if bundled_runtime(&app).is_some() {
            LocalDaemonStatus::Stopped
        } else {
            LocalDaemonStatus::NotBundled
        }
    }))
}

#[tauri::command]
pub async fn start_local_daemon(
    app: AppHandle,
    origin: String,
    user: String,
) -> Result<LocalDaemonStatus, String> {
    if origin.trim().is_empty() || user.trim().is_empty() {
        return Err("A signed-in account is required to start the local runtime".into());
    }
    let profile = Profile {
        origin: origin.trim().to_string(),
        user: user.trim().to_string(),
    };
    tauri::async_runtime::spawn_blocking(move || app.state::<LocalDaemon>().start(&app, profile))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn stop_local_daemon(daemon: State<'_, LocalDaemon>) -> Result<LocalDaemonStatus, String> {
    daemon.shutdown();
    Ok(LocalDaemonStatus::Stopped)
}

#[cfg(test)]
mod tests {
    use super::{
        appimage_environment, ready_port, runtime_in, separate_data_dir,
        strip_windows_verbatim_prefix, Profile, Runtime,
    };
    use std::ffi::OsString;
    use std::path::{Path, PathBuf};

    fn profile() -> Profile {
        Profile {
            origin: "https://api.concors.dev".into(),
            user: "user_1".into(),
        }
    }

    #[test]
    fn only_a_debug_build_moves_its_data_and_an_explicit_folder_wins() {
        let home = || Some(PathBuf::from("/home/person"));
        assert_eq!(
            separate_data_dir(true, home(), false),
            Some(PathBuf::from("/home/person/.concors-dev"))
        );
        assert_eq!(separate_data_dir(false, home(), false), None);
        assert_eq!(separate_data_dir(true, home(), true), None);
        assert_eq!(separate_data_dir(true, None, false), None);
    }

    #[test]
    fn startup_outlasts_the_gateways_own_wait_for_its_session_host() {
        // `ensureSessionHost` waits 20 s before the gateway even listens; a cold Windows start
        // needs about that long. Anything near it kills a fresh install's runtime mid-start.
        assert!(super::STARTUP_TIMEOUT >= std::time::Duration::from_secs(45));
    }

    #[test]
    fn readiness_requires_a_loopback_address_and_real_port() {
        assert_eq!(
            ready_port("concors-daemon 0.3.0 ready at http://127.0.0.1:49321\n"),
            Some(49321)
        );
        for invalid in [
            "ready at http://127.0.0.1:7420",
            "concors-daemon 0.3.0 ready at http://0.0.0.0:7420",
            "concors-daemon 0.3.0 ready at http://127.0.0.1:0",
            "concors-daemon 0.3.0 ready at http://127.0.0.1:99999",
        ] {
            assert_eq!(ready_port(invalid), None);
        }
    }
    #[cfg(unix)]
    #[test]
    fn each_gateway_gets_a_fresh_token_that_only_the_app_learns() {
        use std::fs;
        use std::os::unix::fs::PermissionsExt;
        use std::time::Duration;
        let root = std::env::temp_dir().join(format!("concors-token-test-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let script = root.join("daemon");
        let seen = root.join("seen");
        // A stand-in gateway that records the token it was given, then reports ready.
        fs::write(
            &script,
            format!(
                "#!/bin/sh\nprintf %s \"$CONCORS_LOCAL_TOKEN\" > '{}'\necho 'concors-daemon 0.0.0 ready at http://127.0.0.1:4321'\nexec sleep 10\n",
                seen.display()
            ),
        )
        .unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o700)).unwrap();
        let runtime = Runtime {
            program: script,
            script: None,
        };
        let log = root.join("log");
        let launch =
            || super::launch(&runtime, &log, &profile(), None, Duration::from_secs(5)).unwrap();
        let mut first = launch();
        assert_eq!(first.port, 4321);
        assert_eq!(first.token.len(), 64);
        assert!(first.token.chars().all(|c| c.is_ascii_hexdigit()));
        assert_eq!(fs::read_to_string(&seen).unwrap(), first.token);
        // The gateway's output goes to the log; the token must not.
        assert!(!fs::read_to_string(&log).unwrap().contains(&first.token));
        let mut second = launch();
        assert_ne!(second.token, first.token);
        for running in [&mut first, &mut second] {
            let _ = running.child.kill();
            let _ = running.child.wait();
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn startup_failure_is_bounded_and_does_not_claim_a_running_gateway() {
        use std::fs;
        use std::os::unix::fs::PermissionsExt;
        use std::time::{Duration, Instant};
        let root = std::env::temp_dir().join(format!("concors-launch-test-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let script = root.join("daemon");
        fs::write(&script, "#!/bin/sh\nexec sleep 10\n").unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o700)).unwrap();
        let runtime = Runtime {
            program: script.clone(),
            script: None,
        };
        let start = Instant::now();
        assert!(super::launch(
            &runtime,
            &root.join("log"),
            &profile(),
            None,
            Duration::from_millis(100)
        )
        .is_err());
        assert!(start.elapsed() < Duration::from_secs(2));
        fs::write(&script, "#!/bin/sh\nexit 1\n").unwrap();
        assert!(super::launch(
            &runtime,
            &root.join("log"),
            &profile(),
            None,
            Duration::from_secs(1)
        )
        .is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_windows_bundle_runs_its_node_with_the_cli_and_needs_both() {
        use std::fs;
        let root =
            std::env::temp_dir().join(format!("concors-runtime-test-{}", std::process::id()));
        let daemon = root.join("daemon");
        fs::create_dir_all(daemon.join("bin")).unwrap();
        fs::create_dir_all(daemon.join("lib")).unwrap();
        fs::write(daemon.join("bin").join("node.exe"), "").unwrap();
        assert_eq!(runtime_in(&root, true), None);
        fs::write(daemon.join("lib").join("cli.js"), "").unwrap();
        assert_eq!(
            runtime_in(&root, true),
            Some(Runtime {
                program: daemon.join("bin").join("node.exe"),
                script: Some(daemon.join("lib").join("cli.js")),
            })
        );
        // A Unix bundle is its launcher script alone.
        assert_eq!(runtime_in(&root, false), None);
        fs::write(daemon.join("bin").join("concors-daemon"), "").unwrap();
        assert_eq!(
            runtime_in(&root, false),
            Some(Runtime {
                program: daemon.join("bin").join("concors-daemon"),
                script: None,
            })
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn windows_verbatim_prefixes_are_stripped_for_drive_and_unc_paths() {
        assert_eq!(
            strip_windows_verbatim_prefix(Path::new(r"\\?\C:\Users\fei\AppData\Local\Concors")),
            PathBuf::from(r"C:\Users\fei\AppData\Local\Concors")
        );
        assert_eq!(
            strip_windows_verbatim_prefix(Path::new(r"\\?\d:\Apps\Concors")),
            PathBuf::from(r"d:\Apps\Concors")
        );
        assert_eq!(
            strip_windows_verbatim_prefix(Path::new(r"\\?\UNC\server\share\Concors")),
            PathBuf::from(r"\\server\share\Concors")
        );
        assert_eq!(
            strip_windows_verbatim_prefix(Path::new(r"\\?\unc\server\share\Concors")),
            PathBuf::from(r"\\server\share\Concors")
        );
        // Non-verbatim, Unix, and volume-GUID paths stay untouched.
        for unchanged in [
            r"C:\Users\fei\AppData\Local\Concors",
            r"\\?\Volume{01234567-89ab-cdef-0123-456789abcdef}\Concors",
            "/opt/concors/resources",
        ] {
            assert_eq!(
                strip_windows_verbatim_prefix(Path::new(unchanged)),
                PathBuf::from(unchanged)
            );
        }
    }

    #[cfg(windows)]
    #[test]
    fn a_canonicalized_windows_resource_dir_drops_its_verbatim_prefix() {
        use std::fs;
        let root = std::env::temp_dir().join(format!(
            "concors-verbatim-runtime-test-{}",
            std::process::id()
        ));
        let daemon = root.join("daemon");
        fs::create_dir_all(daemon.join("bin")).unwrap();
        fs::create_dir_all(daemon.join("lib")).unwrap();
        fs::write(daemon.join("bin").join("node.exe"), "").unwrap();
        fs::write(daemon.join("lib").join("cli.js"), "").unwrap();

        let canonical = fs::canonicalize(&root).unwrap();
        assert!(canonical.to_string_lossy().starts_with(r"\\?\"));

        let runtime = runtime_in(&canonical, true).unwrap();
        assert!(!runtime.program.to_string_lossy().starts_with(r"\\?\"));
        let script = runtime.script.as_ref().unwrap();
        assert!(!script.to_string_lossy().starts_with(r"\\?\"));
        assert!(runtime.program.is_file());
        assert!(script.is_file());

        fs::remove_dir_all(root).unwrap();
    }

    /// What the AppImage's AppRun and GTK hook actually set, as recorded from a release build.
    #[test]
    fn an_appimage_leaves_its_own_search_paths_out_of_the_daemon() {
        let appdir = "/tmp/.mount_ConcorAbC123";
        let variables = [
            (
                "PATH",
                format!("{appdir}/usr/bin/:{appdir}/usr/sbin/:/usr/local/bin:/usr/bin"),
            ),
            (
                "LD_LIBRARY_PATH",
                format!("{appdir}/usr/lib/:{appdir}/lib64/:"),
            ),
            ("PYTHONHOME", format!("{appdir}/usr/")),
            (
                "XDG_DATA_DIRS",
                format!("{appdir}/usr/share/:{appdir}/usr/share:/usr/share:"),
            ),
            ("GTK_PATH", format!("{appdir}//usr/lib/gtk-3.0")),
            ("GDK_BACKEND", "x11".into()),
            ("APPIMAGE", "/home/someone/Concors.AppImage".into()),
            ("APPDIR", appdir.into()),
            ("HOME", "/home/someone".into()),
            ("DISPLAY", ":0".into()),
            // Not inside the mount, however similar the name.
            ("EDITOR_PATH", "/tmp/.mount_ConcorAbC1234/usr/bin".into()),
        ]
        .map(|(name, value)| (OsString::from(name), OsString::from(value)));
        let mut changes = appimage_environment(variables, Path::new(appdir));
        changes.sort();
        let expected: Vec<(OsString, Option<OsString>)> = [
            ("APPDIR", None),
            ("APPIMAGE", None),
            ("GDK_BACKEND", None),
            ("GTK_PATH", None),
            ("LD_LIBRARY_PATH", None),
            ("PATH", Some("/usr/local/bin:/usr/bin")),
            ("PYTHONHOME", None),
            ("XDG_DATA_DIRS", Some("/usr/share")),
        ]
        .into_iter()
        .map(|(name, value)| (name.into(), value.map(OsString::from)))
        .collect();
        assert_eq!(changes, expected);
    }

    #[test]
    fn identity_decides_whether_a_running_gateway_can_be_reused() {
        let prod = profile();
        assert_eq!(prod, profile());
        // A different account on the same control plane needs its own data partition.
        assert_ne!(
            prod,
            Profile {
                origin: "https://api.concors.dev".into(),
                user: "user_2".into(),
            }
        );
        // So does the same user against a different control plane.
        assert_ne!(
            prod,
            Profile {
                origin: "http://localhost:3000".into(),
                user: "user_1".into(),
            }
        );
    }
}
