// The project windows, one project each: which window holds which file, opening one (it
// focuses the window holding it, fills a blank front window, or opens a cascaded new one),
// the session reopened at the next launch, and quitting, each window asking about its
// unsaved changes.
use crate::macos::{add_delegate_method, set_title_bar};
use objc2::runtime::{AnyObject, Imp, Sel};
use serde::Serialize;
use std::{
    collections::HashMap,
    fs,
    path::Path,
    sync::{Mutex, OnceLock},
};
use tauri::{
    utils::config::WindowConfig, webview::NewWindowResponse, AppHandle, Emitter, LogicalPosition, Manager, State,
    WebviewWindow, WebviewWindowBuilder,
};
use tauri_plugin_dialog::DialogExt;

/// A project file for a window to open once its page is ready. `untitled`: shown as a
/// new document, like the sample, so saving asks where.
#[derive(Serialize)]
pub struct Opening {
    path: String,
    untitled: bool,
}

/// What a project window holds, as its page last said.
struct Document {
    path: Option<String>,
    /// A fresh project nobody has touched: the next project opens in its place.
    blank: bool,
}

/// The project windows ("project-1", "project-2"…), one project each. Opening a
/// project brings its window forward if it is open already, fills the front
/// window if that one is blank, or opens a new window. Helix stays open without
/// any, as Pages does: only quitting closes them all and then ends (`quitting`).
#[derive(Default)]
pub struct Projects(Mutex<ProjectWindows>);

#[derive(Default)]
struct ProjectWindows {
    count: u32,
    documents: HashMap<String, Document>,
    openings: HashMap<String, Opening>,
    quitting: bool,
    /// Quitting to start the version just installed (`install_update`).
    relaunch: bool,
}

impl Opening {
    /// The project file, unless it opens as a new document.
    fn file(&self) -> Option<&String> {
        (!self.untitled).then_some(&self.path)
    }
}

impl ProjectWindows {
    /// Gives `opening` to the window `label`, taken from now on: a second project never
    /// lands in the same window, and the same file is found open at once.
    fn hold(&mut self, label: &str, opening: Opening) {
        let path = opening.file().cloned();
        self.documents.insert(label.into(), Document { path, blank: false });
        self.openings.insert(label.into(), opening);
    }

    /// A new window's label, and its project held at once: with the lock still held,
    /// no other opening (the Finder's, the last session's) can take the same file.
    fn reserve(&mut self, opening: Option<Opening>) -> String {
        self.count += 1;
        let label = format!("project-{}", self.count);
        if let Some(opening) = opening {
            self.hold(&label, opening);
        }
        label
    }
}

/// New windows cascade down and right from the front one, as in the Finder.
const CASCADE: f64 = 22.0;

pub fn is_project(label: &str) -> bool {
    label.starts_with("project-")
}

/// The project windows open (the engine's aside).
fn project_windows(app: &AppHandle) -> Vec<WebviewWindow> {
    app.webview_windows().into_values().filter(|w| is_project(w.label())).collect()
}

/// The project window in front, if any.
pub fn front_window(app: &AppHandle) -> Option<WebviewWindow> {
    let windows = project_windows(app);
    windows.iter().find(|w| w.is_focused().unwrap_or(false)).or(windows.first()).cloned()
}

/// Opens a project window; blank unless it has something to open.
pub fn new_window(app: &AppHandle, opening: Option<Opening>) -> tauri::Result<()> {
    let label = app.state::<Projects>().0.lock().unwrap().reserve(opening);
    build_window(app, label)
}

/// Builds the window `label` from the "project" template in tauri.conf.json.
fn build_window(app: &AppHandle, label: String) -> tauri::Result<()> {
    let template = app.config().app.windows.iter().find(|w| w.label == "project").expect("window template");
    let front = front_window(app);
    // The first window appears where the last one was; the others appear once cascaded.
    let config = WindowConfig { label, visible: front.is_none(), ..template.clone() };
    // A project window only ever shows Helix: a link in a text a file brought (a graph's
    // title…) neither takes the window elsewhere nor opens another.
    let window = WebviewWindowBuilder::from_config(app, &config)?
        .on_navigation(|url| url.scheme() == "tauri" || (cfg!(debug_assertions) && url.host_str() == Some("localhost")))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()?;
    if let Some(front) = front {
        // A front window still being made (Helix launched by opening a file) can't say
        // where it is yet: the new one then keeps the remembered frame.
        if let (Ok(at), Ok(scale), Ok(size)) = (front.outer_position(), front.scale_factor(), front.inner_size()) {
            let at = at.to_logical::<f64>(scale);
            window.set_size(size)?;
            window.set_position(LogicalPosition::new(at.x + CASCADE, at.y + CASCADE))?;
        }
        window.show()?;
        window.set_focus()?;
    }
    Ok(())
}

/// Opens `opening` in the window `into` if that one is blank, else as described on `Projects`.
pub fn open(app: &AppHandle, into: Option<String>, opening: Opening) -> tauri::Result<()> {
    let state = app.state::<Projects>();
    let mut projects = state.0.lock().unwrap();
    let path = opening.file();
    if let Some((label, _)) = projects.documents.iter().find(|(_, d)| path.is_some() && d.path.as_ref() == path) {
        // Open already: its window comes forward, or, still being made, shows itself.
        return app.get_webview_window(label).map_or(Ok(()), |window| window.set_focus());
    }
    let blank = |label: &String| is_project(label) && projects.documents.get(label).is_none_or(|d| d.blank);
    let Some(label) = into.filter(blank) else {
        let label = projects.reserve(Some(opening));
        drop(projects);
        return build_window(app, label);
    };
    projects.hold(&label, opening);
    drop(projects);
    app.emit_to(label, "opening", ())
}

#[tauri::command]
pub fn take_opening(window: WebviewWindow, projects: State<Projects>) -> Option<Opening> {
    projects.0.lock().unwrap().openings.remove(window.label())
}

/// The window's title, its project file, its unsaved-changes dot (in the close button),
/// and whether it is blank.
#[tauri::command]
pub fn set_document(
    app: AppHandle,
    window: WebviewWindow,
    projects: State<Projects>,
    title: String,
    path: Option<String>,
    edited: bool,
    blank: bool,
) {
    let template = app.config().app.windows.iter().find(|w| w.label == "project");
    if let Some(at) = template.and_then(|w| w.traffic_light_position.as_ref()) {
        set_title_bar(&window, &title, edited, (at.x, at.y));
    }
    let mut projects = projects.0.lock().unwrap();
    if !projects.openings.contains_key(window.label()) {
        projects.documents.insert(window.label().into(), Document { path, blank });
    }
}

/// Why projects didn't open: a file that is gone (moved or deleted since), or a window
/// that couldn't be made.
#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum OpenFailure {
    Gone { path: String },
    Failed { message: String },
}

#[tauri::command]
pub async fn open_projects(app: AppHandle, window: WebviewWindow, paths: Vec<String>) -> Result<(), OpenFailure> {
    if let Some(gone) = paths.iter().find(|path| !Path::new(path).is_file()) {
        return Err(OpenFailure::Gone { path: gone.clone() });
    }
    for path in paths {
        open(&app, Some(window.label().into()), Opening { path, untitled: false })
            .map_err(|e| OpenFailure::Failed { message: e.to_string() })?;
    }
    Ok(())
}

/// The sample project, which ships inside the app, opened as a new document.
#[tauri::command]
pub async fn open_sample(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    let path = app.path().resource_dir().map_err(|e| e.to_string())?.join("Helix Sample.hlx");
    let opening = Opening { path: path.to_string_lossy().into_owned(), untitled: true };
    open(&app, Some(window.label().into()), opening).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn new_project(app: AppHandle) -> Result<(), String> {
    new_window(&app, None).map_err(|e| e.to_string())
}

/// File ▸ Open…: the Open panel, then the project opens as `open` decides.
#[tauri::command]
pub fn choose_project(app: AppHandle, window: WebviewWindow) {
    let into = window.label().to_string();
    app.dialog().file().set_title("Open Project").add_filter("Helix Project", &["hlx"]).pick_file(move |file| {
        if let Some(path) = file.and_then(|file| file.into_path().ok()) {
            let _ = open(&app, Some(into), Opening { path: path.to_string_lossy().into_owned(), untitled: false });
        }
    });
}

/// A window refused to close (its user chose Cancel): Helix doesn't quit after all.
#[tauri::command]
pub fn cancel_quit(projects: State<Projects>) {
    let mut projects = projects.0.lock().unwrap();
    projects.quitting = false;
    projects.relaunch = false;
}

// ── Session ──────────────────────────────────────────────────────────────
// The project files still open when Helix quits, reopened at the next launch, each
// in its window (as Pages does). A project closed before quitting doesn't come back.

/// One path per line, in Helix's data folder.
fn session_file(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_data_dir().ok().map(|dir| dir.join("open-projects"))
}

fn save_session(app: &AppHandle) {
    let state = app.state::<Projects>();
    let projects = state.0.lock().unwrap();
    let mut open: Vec<_> = projects.documents.iter().filter_map(|(label, d)| Some((label, d.path.as_ref()?))).collect();
    // In the order they were opened: "project-2" before "project-10".
    open.sort_by_key(|(label, _)| label.trim_start_matches("project-").parse::<u32>().unwrap_or(0));
    let text = open.iter().map(|(_, path)| path.as_str()).collect::<Vec<_>>().join("\n");
    if let Some(file) = session_file(app) {
        let _ = file.parent().map(fs::create_dir_all);
        let _ = fs::write(file, text);
    }
}

/// Reopens the last session's projects that are still there, else a blank project. Like the
/// Finder's, each goes through `open`: a file already opened (Helix launched by opening it)
/// isn't opened twice. A project that can't be reopened never stops Helix.
pub fn restore_session(app: &AppHandle) {
    let text = session_file(app).and_then(|file| fs::read_to_string(file).ok()).unwrap_or_default();
    for path in text.lines().filter(|path| Path::new(path).is_file()) {
        let _ = open(app, None, Opening { path: path.into(), untitled: false });
    }
    let opened = !app.state::<Projects>().0.lock().unwrap().documents.is_empty();
    if !opened && front_window(app).is_none() {
        let _ = new_window(app, None);
    }
}

/// Remembers the open projects and closes their windows, each asking about its unsaved
/// changes: Helix ends after the last one (see `window_closed`), or starts again if `relaunch`.
/// False when no window is open.
pub fn close_projects(app: &AppHandle, relaunch: bool) -> bool {
    save_session(app);
    let windows = project_windows(app);
    if windows.is_empty() {
        return false;
    }
    let state = app.state::<Projects>();
    let mut projects = state.0.lock().unwrap();
    projects.quitting = true;
    projects.relaunch = relaunch;
    drop(projects);
    for window in windows {
        let _ = window.close();
    }
    true
}

/// Quitting (Helix ▸ Quit, the Dock, the app switcher, logout) asks the app delegate
/// `applicationShouldTerminate:`, which tao doesn't answer, so Helix would quit
/// without asking to save. This answers "not now" and closes the project windows
/// instead: each asks about its unsaved changes, and once the last one is closed
/// Helix ends (see `window_closed`).
pub fn ask_before_quitting(app: &AppHandle) {
    static APP: OnceLock<AppHandle> = OnceLock::new();
    extern "C-unwind" fn should_terminate(_: &AnyObject, _: Sel, _: &AnyObject) -> usize {
        let Some(app) = APP.get() else { return 1 };
        // NSTerminateCancel (0) while windows are closing, else NSTerminateNow (1).
        usize::from(!close_projects(app, false))
    }
    let _ = APP.set(app.clone());
    unsafe {
        let imp: Imp = std::mem::transmute(should_terminate as extern "C-unwind" fn(_, _, _) -> _);
        add_delegate_method(objc2::sel!(applicationShouldTerminate:), imp, c"Q@:@");
    }
}

/// Files opened from the Finder (a double-click, Open With, a drop on the Dock icon), each
/// as `open` decides.
pub fn open_files(app: &AppHandle, paths: Vec<std::path::PathBuf>) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        for path in paths {
            let into = front_window(&app).map(|w| w.label().to_string());
            let path = path.to_string_lossy().into_owned();
            let _ = open(&app, into, Opening { path, untitled: false });
        }
    });
}

/// A project window closed: once it was the last, Helix ends if quitting, starts again
/// after an update, or stays open (the engine window then sets the menu bar).
pub fn window_closed(app: &AppHandle, label: &str) {
    let state = app.state::<Projects>();
    let mut projects = state.0.lock().unwrap();
    projects.documents.remove(label);
    projects.openings.remove(label);
    let (quitting, relaunch) = (projects.quitting, projects.relaunch);
    drop(projects);
    if !project_windows(app).iter().any(|w| w.label() != label) {
        if relaunch {
            app.restart();
        } else if quitting {
            app.exit(0);
        } else {
            let _ = app.emit_to("engine", "no-windows", ());
        }
    }
}
