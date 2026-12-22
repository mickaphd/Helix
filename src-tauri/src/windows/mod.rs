// Everything Helix asks of Windows itself, the same functions as `macos/` offers (main.rs
// calls either `os`). A first version, for trying Helix in Windows 11: what is left out
// (the PDF, recent projects) is listed in `.claude/notes/platforms.md`.
use crate::projects;
use std::{
    ffi::CStr,
    fs,
    path::{Path, PathBuf},
    process::Command,
    sync::Mutex,
};
use tauri::{utils::config::WindowConfig, AppHandle, RunEvent, Url, WebviewWindow};
use tauri_plugin_updater::Update;
use windows::{
    core::PCWSTR,
    Win32::{
        Foundation::HGLOBAL,
        System::{
            DataExchange::{CloseClipboard, GetClipboardData, OpenClipboard},
            Memory::{GlobalLock, GlobalUnlock},
        },
    },
    UI::ViewManagement::{UIColorType, UISettings},
};

/// Helix as Tauri starts it, one at a time: started again (a file double-clicked, its icon),
/// it only tells the one running, which comes forward and opens the files.
pub fn builder() -> tauri::Builder<tauri::Wry> {
    tauri::Builder::default().plugin(tauri_plugin_single_instance::init(|app, args, folder| {
        if let Some(window) = projects::front_window(app) {
            let _ = projects::bring_forward(&window);
        }
        projects::open_files(app, files(args, Path::new(&folder)));
    }))
}

/// The files among what Helix was started with, from `folder`.
fn files(args: impl IntoIterator<Item = impl AsRef<Path>>, folder: &Path) -> Vec<PathBuf> {
    args.into_iter().skip(1).map(|arg| folder.join(arg)).filter(|path| path.is_file()).collect()
}

/// Before any window opens: the projects Helix was started with (Open With, a drop on its icon).
pub fn setup(app: &AppHandle) {
    let paths = files(std::env::args_os(), &std::env::current_dir().unwrap_or_default());
    if !paths.is_empty() {
        projects::open_files(app, paths);
    }
}

pub fn on_event(_: &AppHandle, _: RunEvent) {}

/// Whether `url` is Helix's own page, as Windows serves it (no other port: another server's).
pub fn is_own_page(url: &Url) -> bool {
    url.scheme() == "http" && url.host_str() == Some("tauri.localhost") && url.port().is_none()
}

/// A project window opaque, with no effect behind it: Windows's own menu bar, drawn over a
/// see-through window, lost its words.
pub fn window_look(config: WindowConfig) -> WindowConfig {
    WindowConfig { transparent: false, window_effects: None, ..config }
}

/// Whether Helix ends with its last project window: yes, as a Windows app does.
pub const ENDS_WITH_LAST_WINDOW: bool = true;

/// The update downloaded. Its installer ends Helix at once, asking nothing: it waits for the
/// projects to be closed.
static UPDATE: Mutex<Option<(Update, Vec<u8>)>> = Mutex::new(None);

pub fn install(update: Update, bytes: Vec<u8>) -> tauri_plugin_updater::Result<()> {
    *UPDATE.lock().unwrap() = Some((update, bytes));
    Ok(())
}

/// Starts Helix again: the update's installer does, else Helix itself.
pub fn restart(app: &AppHandle) {
    if let Some((update, bytes)) = UPDATE.lock().unwrap().take() {
        let _ = update.install(bytes);
    }
    app.request_restart()
}

/// Whether two paths are one file, however they are written (another case, a link).
pub fn same_file(a: &str, b: &str) -> bool {
    a == b || fs::canonicalize(a).is_ok_and(|a| fs::canonicalize(b).is_ok_and(|b| a == b))
}

/// Windows has nothing to add to a rename (`files::write_atomically` does it).
pub fn replace_file(_old: &Path, _new: &Path) -> bool {
    false
}

/// Windows has nothing to add to a window just built.
pub fn window_built(_: &WebviewWindow) {}

#[tauri::command]
pub fn set_recent_documents(_paths: Vec<String>) {}

/// The accent color chosen in Settings ▸ Personalization ▸ Colors, as `#RRGGBB`.
#[tauri::command]
pub fn accent_color() -> Option<String> {
    let color = UISettings::new().ok()?.GetColorValue(UIColorType::Accent).ok()?;
    Some(format!("#{:02X}{:02X}{:02X}", color.R, color.G, color.B))
}

/// The text on the clipboard, if it holds some: what a command of Helix's own reads (Paste
/// Column Names), which the web view could only do after asking, unlike a paste.
#[tauri::command]
pub fn clipboard_text() -> Option<String> {
    const UNICODE_TEXT: u32 = 13; // CF_UNICODETEXT
    unsafe {
        OpenClipboard(None).ok()?;
        let text = GetClipboardData(UNICODE_TEXT).ok().and_then(|data| {
            let held = HGLOBAL(data.0);
            let start = PCWSTR(GlobalLock(held).cast());
            let text = if start.is_null() { None } else { start.to_string().ok() };
            let _ = GlobalUnlock(held);
            text
        });
        let _ = CloseClipboard();
        text
    }
}

/// The page says "Running…" itself (`nativeWheel`).
#[tauri::command]
pub fn set_spinner(_window: WebviewWindow, _at: Option<(f64, f64)>) {}

/// Shows a folder in the Explorer.
pub fn show_folder(path: &Path) {
    let _ = Command::new("explorer").arg(path).spawn();
}

/// Opens `url` in the default browser.
pub fn open_url(url: &CStr) {
    let _ = Command::new("explorer").arg(&*url.to_string_lossy()).spawn();
}

/// The window's title, "*" before it while it has unsaved changes, as Notepad's.
pub fn set_title_bar(window: &WebviewWindow, _: &WindowConfig, title: &str, edited: bool) {
    let _ = window.set_title(&format!("{}{title}", if edited { "*" } else { "" }));
}

pub mod pdf {
    use tauri::ipc::Response;

    #[tauri::command]
    pub async fn pdf_of(_svg: String, _width: f64, _height: f64) -> Result<Response, String> {
        Err("PDF export isn't available on Windows yet.".into())
    }
}
