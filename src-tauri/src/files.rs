// What the page reads and writes on disk: projects, the images placed on figures and
// exports (only the types Helix uses, written atomically), and My Palettes in Helix's data folder.
use crate::os::replace_file;
use std::{
    fs,
    io::{ErrorKind, Read, Write},
    path::Path,
};
use tauri::{
    ipc::{InvokeBody, Request, Response},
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

// Reading and writing are `async`, off the main thread: a file on a slow network disk, or that
// iCloud must bring back first, never freezes the windows.

/// A project's text; "gone" when there is no such file.
#[tauri::command(async)]
pub fn read_text(path: String) -> Result<String, String> {
    check_extension(&path, &["hlx"])?;
    fs::read_to_string(path).map_err(|e| if e.kind() == ErrorKind::NotFound { "gone".into() } else { e.to_string() })
}

const IMAGES: [&str; 5] = ["png", "jpg", "jpeg", "tif", "tiff"];

/// The first of `paths`, images, there is.
#[tauri::command(async)]
pub fn first_found(paths: Vec<String>) -> Option<String> {
    paths.into_iter().find(|p| check_extension(p, &IMAGES).is_ok() && Path::new(p).is_file())
}

/// The largest image a figure takes: a file of a project could name anything (a device
/// that never ends), and an image is held whole in memory.
const IMAGE_LIMIT: u64 = 512 << 20;

/// An image placed on a figure: its bytes, raw.
#[tauri::command(async)]
pub fn read_image(path: String) -> Result<Response, String> {
    check_extension(&path, &IMAGES)?;
    let mut bytes = Vec::new();
    fs::File::open(&path).and_then(|f| f.take(IMAGE_LIMIT + 1).read_to_end(&mut bytes)).map_err(|e| e.to_string())?;
    if bytes.len() as u64 > IMAGE_LIMIT {
        return Err(format!("{path} is larger than 512 MB"));
    }
    Ok(Response::new(bytes))
}

/// Writes the raw request body to the (URL-encoded) `path` header, atomically.
#[tauri::command(async)]
pub fn write_file(request: Request) -> Result<(), String> {
    let header = request.headers().get("path").and_then(|v| v.to_str().ok()).ok_or("missing path")?;
    let path = percent_encoding::percent_decode_str(header).decode_utf8().map_err(|e| e.to_string())?;
    check_extension(&path, &["hlx", "png", "jpg", "jpeg", "tif", "tiff", "svg", "pdf", "xlsx", "csv"])?;
    let InvokeBody::Raw(data) = request.body() else { return Err("expected raw bytes".into()) };
    write_atomically(Path::new(path.as_ref()), data)
}

/// A temp file put in place of `path`, so a save is never left half-written: its bytes are
/// on the disk (`sync_all`, a full flush on macOS) before the name points at them, so a
/// power cut right after can't leave an empty file under the old name. macOS replaces a file
/// already there, keeping its Finder tags, rights and creation date; where it can't (some
/// network disks), and for a new file, a rename. A link's file is the one written; one that is
/// read-only is refused, as the swap would go over it.
pub fn write_atomically(path: &Path, data: &[u8]) -> Result<(), String> {
    let real = fs::canonicalize(path);
    let path = real.as_deref().unwrap_or(path);
    if fs::metadata(path).is_ok_and(|m| m.permissions().readonly()) {
        return Err("it is read-only".into());
    }
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".tmp"); // beside it: "Data.hlx.tmp"
    let write = || -> std::io::Result<()> {
        let mut file = fs::File::create(&tmp)?;
        file.write_all(data)?;
        file.sync_all()?;
        if path.exists() && replace_file(path, Path::new(&tmp)) {
            return Ok(());
        }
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

// Unix only: links, rights and tags as macOS keeps them.
#[cfg(all(test, unix))]
mod tests {
    use super::write_atomically;
    use std::{
        fs,
        os::unix::fs::{symlink, PermissionsExt},
        process::Command,
    };

    #[test]
    fn a_save_keeps_the_files_tags_rights_date_and_link() {
        let dir = std::env::temp_dir().join(format!("helix-save-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let (file, link) = (dir.join("Data é.hlx"), dir.join("Link.hlx"));
        write_atomically(&file, b"first").unwrap();
        symlink(&file, &link).unwrap();
        fs::set_permissions(&file, fs::Permissions::from_mode(0o640)).unwrap();
        let tag = |args: &[&str]| Command::new("xattr").args(args).arg(&file).output().unwrap().stdout;
        tag(&["-w", "com.apple.metadata:_kMDItemUserTags", "red"]);
        let created = fs::metadata(&file).unwrap().created().unwrap();

        std::thread::sleep(std::time::Duration::from_millis(50)); // a new file's date would differ
        for (path, text) in [(&file, "second"), (&link, "third")] {
            write_atomically(path, text.as_bytes()).unwrap();
            assert_eq!(fs::read_to_string(&file).unwrap(), text);
            let now = fs::metadata(&file).unwrap();
            assert_eq!(now.permissions().mode() & 0o777, 0o640);
            assert!(now.created().unwrap().duration_since(created).unwrap_or_default().as_millis() < 1); // macOS rounds it
            assert!(now.modified().unwrap() > created + std::time::Duration::from_millis(40)); // the save's own date
            assert_eq!(tag(&["-p", "com.apple.metadata:_kMDItemUserTags"]), b"red\n");
        }
        assert!(fs::symlink_metadata(&link).unwrap().is_symlink());
        fs::set_permissions(&file, fs::Permissions::from_mode(0o440)).unwrap();
        assert!(write_atomically(&file, b"over a read-only file").is_err());
        assert_eq!(fs::read_to_string(&file).unwrap(), "third");
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 2); // no temp file left
        fs::remove_dir_all(&dir).unwrap();
    }
}
