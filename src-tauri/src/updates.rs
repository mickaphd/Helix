// Updates: a newer Helix read from the latest release's `latest.json` on GitHub
// (`tauri.conf.json`), downloaded, checked against Helix's public key and put in place
// of this one; Helix then quits as usual and starts again.
use crate::projects::{close_projects, restart};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
use tauri::{
    window::{ProgressBarState, ProgressBarStatus},
    AppHandle, Manager, State,
};
use tauri_plugin_updater::{Update, UpdaterExt};

/// The update found by the last check, kept until it is installed.
#[derive(Default)]
pub struct Found(Mutex<Option<Update>>);

/// True the first time a window asks in this launch: only it checks for updates at launch,
/// as each window restored would otherwise ask the same at once.
#[tauri::command]
pub fn first_launch_check() -> bool {
    static ASKED: AtomicBool = AtomicBool::new(false);
    !ASKED.swap(true, Ordering::Relaxed)
}

/// The newer version out ("1.0.8"), if any. Fails with "offline" when GitHub can't be
/// reached, "unavailable" when it answers without the latest release's `latest.json`.
#[tauri::command]
pub async fn check_update(app: AppHandle, found: State<'_, Found>) -> Result<Option<String>, &'static str> {
    let failed = |e: tauri_plugin_updater::Error| match e {
        tauri_plugin_updater::Error::Reqwest(_) => "offline",
        _ => "unavailable",
    };
    let update = app.updater().map_err(failed)?.check().await.map_err(failed)?;
    let version = update.as_ref().map(|u| u.version.clone());
    *found.0.lock().unwrap() = update;
    Ok(version)
}

/// Downloads and installs the update found, its progress on the Dock icon, then closes
/// the projects (each asks about its changes) and starts the new Helix. A window that
/// stays open only delays it: the new version is in place for the next launch.
#[tauri::command]
pub async fn install_update(app: AppHandle, found: State<'_, Found>) -> Result<(), String> {
    let Some(update) = found.0.lock().unwrap().take() else { return Ok(()) };
    let engine = app.get_webview_window("engine");
    let progress = |status, progress| {
        if let Some(engine) = &engine {
            let _ = engine.set_progress_bar(ProgressBarState { status: Some(status), progress });
        }
    };
    let mut received = 0;
    let installed = update
        .download_and_install(
            |chunk, total| {
                received += chunk as u64;
                progress(ProgressBarStatus::Normal, total.map(|total| received * 100 / total.max(1)));
            },
            || {},
        )
        .await;
    progress(ProgressBarStatus::None, None);
    installed.map_err(|e| e.to_string())?;
    if !close_projects(&app, true) {
        restart(&app);
    }
    Ok(())
}
