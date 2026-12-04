// What the page reads and writes on disk: projects and exports (only the types Helix
// uses, written atomically), and My Palettes in Helix's data folder.
use std::{fs, path::Path};
use tauri::{
    ipc::{InvokeBody, Request},
    AppHandle, Manager,
};

/// Only the file types Helix actually reads or writes, so even a compromised
/// page can't touch anything else on disk.
fn check_extension(path: &str, allowed: &[&str]) -> Result<(), String> {
    let ext = Path::new(path).extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase);
    match ext {
        Some(ext) if allowed.contains(&ext.as_str()) => Ok(()),
        _ => Err(format!("Helix can't access {path}")),
    }
}

#[tauri::command]
pub fn read_text(path: String) -> Result<String, String> {
    check_extension(&path, &["hlx"])?;
    fs::read_to_string(path).map_err(|e| e.to_string())
}

/// Writes the raw request body to the (URL-encoded) `path` header, atomically.
#[tauri::command]
pub fn write_file(request: Request) -> Result<(), String> {
    let header = request.headers().get("path").and_then(|v| v.to_str().ok()).ok_or("missing path")?;
    let path = percent_encoding::percent_decode_str(header).decode_utf8().map_err(|e| e.to_string())?;
    check_extension(&path, &["hlx", "png", "jpg", "jpeg", "tif", "tiff", "svg", "pdf"])?;
    let InvokeBody::Raw(data) = request.body() else { return Err("expected raw bytes".into()) };
    write_atomically(Path::new(path.as_ref()), data)
}

/// A temp file renamed over `path`, so a save is never left half-written: its bytes are
/// on the disk (`sync_all`, a full flush on macOS) before the name points at them, so a
/// power cut right after can't leave an empty file under the old name.
fn write_atomically(path: &Path, data: &[u8]) -> Result<(), String> {
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".tmp"); // beside it: "Data.hlx.tmp"
    let write = || -> std::io::Result<()> {
        let mut file = fs::File::create(&tmp)?;
        std::io::Write::write_all(&mut file, data)?;
        file.sync_all()?;
        fs::rename(&tmp, path)
    };
    write().map_err(|e| {
        let _ = fs::remove_file(&tmp); // a failed save leaves nothing behind
        e.to_string()
    })
}

// ── My Palettes ──────────────────────────────────────────────────────────
// The palettes made on this Mac, for every project and window: JSON in Helix's data
// folder, read and checked by the page (src/store/my-palettes.ts).

const PALETTES_FILE: &str = "palettes.json";

/// The file's text, empty before the first palette.
#[tauri::command]
pub fn read_my_palettes(app: AppHandle) -> String {
    app.path().app_data_dir().ok().and_then(|dir| fs::read_to_string(dir.join(PALETTES_FILE)).ok()).unwrap_or_default()
}

#[tauri::command]
pub fn write_my_palettes(app: AppHandle, text: String) -> Result<(), String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    write_atomically(&dir.join(PALETTES_FILE), text.as_bytes())
}
