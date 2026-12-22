// The project windows, one project each: which window holds which file, opening one (it
// focuses the window holding it, fills a blank front window, or opens a cascaded new one),
// the session reopened at the next launch (with what a crash left unsaved: recovery.rs),
// and quitting, each window asking about its unsaved changes.
use crate::files::write_atomically;
use crate::os::{self, same_file, set_title_bar, show_folder};
use crate::recovery::{self, Copies};
use serde::Serialize;
use std::{
    collections::HashMap,
    fs,
    path::Path,
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::{
    ipc::{InvokeBody, Request},
    utils::config::WindowConfig,
    webview::{NewWindowResponse, PageLoadEvent},
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, State, WebviewWindow, WebviewWindowBuilder,
};
use tauri_plugin_dialog::DialogExt;

/// What a window opens once its page is ready.
#[derive(Serialize)]
pub struct Opening {
    /// The file to read (none: a blank project).
    from: Option<String>,
    /// The project's own file; none: a new document, like the sample, so saving asks where.
    path: Option<String>,
    /// A new document's title, if not its file's.
    title: Option<String>,
    /// What it has to say of a recovery copy.
    notice: Option<Notice>,
}

#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
enum Notice {
    Recovered,
    SetAside,
}

/// What a project window holds, as its page last said.
struct Document {
    path: Option<String>,
    /// It has changes to save.
    edited: bool,
    /// Something is being typed in it, which its page has not kept yet.
    typing: bool,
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
    /// When each window's page last started.
    pages: HashMap<String, Instant>,
    /// The recovery copies; none while another Helix keeps its own.
    copies: Option<Copies>,
    /// Those a crash left have been given their windows (`recover`).
    recovered: bool,
    quitting: bool,
    /// Quitting to start the version just installed (`install_update`).
    relaunch: bool,
}

impl Opening {
    fn project(path: String) -> Self {
        Opening { from: Some(path.clone()), path: Some(path), title: None, notice: None }
    }
}

impl From<recovery::Copy> for Opening {
    fn from(copy: recovery::Copy) -> Self {
        let file = copy.file.to_string_lossy().into_owned();
        let (from, notice) = match copy.state {
            recovery::State::Kept => (Some(file), Notice::Recovered),
            recovery::State::SetAside => (copy.path.clone(), Notice::SetAside),
        };
        Opening { from, path: copy.path, title: Some(copy.title), notice: Some(notice) }
    }
}

impl ProjectWindows {
    /// Gives `opening` to the window `label`, taken from now on: a second project never
    /// lands in the same window, and the same file is found open at once.
    fn hold(&mut self, label: &str, opening: Opening) {
        let path = opening.path.clone();
        self.documents.insert(label.into(), Document { path, edited: false, typing: false, blank: false });
        self.openings.insert(label.into(), opening);
    }

    /// The window holding the file at `path`, however it is written (another case, a link).
    fn holding(&self, path: &str) -> Option<&String> {
        let held = |d: &Document| d.path.as_ref().is_some_and(|p| same_file(p, path));
        self.documents.iter().find(|(_, d)| held(d)).map(|(label, _)| label)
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

    /// A window's page starts. Not for the first time (it holds a project, already taken):
    /// its process ended and Tauri started it again, blank. It is given its recovery copy, or
    /// its file; the file not twice in a row, as opening it may be what ends the page.
    fn page_started(&mut self, label: &str) {
        let again = self.pages.insert(label.into(), Instant::now());
        let Some(document) = self.documents.get(label).filter(|_| !self.openings.contains_key(label)) else { return };
        let file = || document.path.clone().filter(|_| again.is_none_or(|t| t.elapsed() > Duration::from_secs(10)));
        let copy = self.copies.as_ref().and_then(|copies| copies.take(label));
        if let Some(opening) = copy.map(Opening::from).or_else(|| file().map(Opening::project)) {
            self.hold(label, opening);
        }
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

/// Brings a window to the front, out of the Dock (the taskbar) if it was put there.
pub fn bring_forward(window: &WebviewWindow) -> tauri::Result<()> {
    window.unminimize()?;
    window.set_focus()
}

/// Opens a project window; blank unless it has something to open.
pub fn new_window(app: &AppHandle, opening: Option<Opening>) -> tauri::Result<()> {
    let label = app.state::<Projects>().0.lock().unwrap().reserve(opening);
    build_window(app, label)
}

/// Every project window's settings: "project" in tauri.conf.json.
fn template(app: &AppHandle) -> &WindowConfig {
    app.config().app.windows.iter().find(|w| w.label == "project").expect("window template")
}

/// Builds the window `label` from its `template`.
fn build_window(app: &AppHandle, label: String) -> tauri::Result<()> {
    let front = front_window(app);
    // The first window appears where the last one was; the others appear once cascaded.
    let config = os::window_look(WindowConfig { label, visible: front.is_none(), ..template(app).clone() });
    // A project window only ever shows Helix (`os::is_own_page`): a link in a text a file
    // brought (a graph's title…) neither takes the window elsewhere nor opens another.
    let window = WebviewWindowBuilder::from_config(app, &config)?
        .on_navigation(|url| os::is_own_page(url) || (cfg!(debug_assertions) && url.host_str() == Some("localhost")))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_page_load(|window, page| {
            if page.event() == PageLoadEvent::Started {
                window.state::<Projects>().0.lock().unwrap().page_started(window.label());
            }
        })
        .build()?;
    os::window_built(&window);
    if let Some(front) = front {
        // A front window still being made (Helix launched by opening a file) can't say
        // where it is yet: the new one then keeps the remembered frame.
        if let (Ok(at), Ok(scale), Ok(size)) = (front.outer_position(), front.scale_factor(), front.inner_size()) {
            let at = at.to_logical::<f64>(scale);
            if !front.is_fullscreen()? {
                window.set_size(size)?;
            }
            window.set_position(LogicalPosition::new(at.x + CASCADE, at.y + CASCADE))?;
        }
        window.show()?;
        window.set_focus()?;
    }
    Ok(())
}

/// Whether the window is in full screen, and whether it is maximized (zoomed, on a Mac): asked
/// at once, each resize of a window asking it.
#[tauri::command]
pub fn fills_screen(window: WebviewWindow) -> tauri::Result<(bool, bool)> {
    Ok((window.is_fullscreen()?, window.is_maximized()?))
}

/// How narrow a project window can be made, as its panels are shown (use-layout.tsx). One
/// narrower widens to it, moved left if its screen's edge would cut it. One filling the screen
/// (full screen, maximized) is left alone, asked again once it no longer does: on Windows, a
/// minimum set brings a maximized window back to its size.
#[tauri::command]
pub fn set_min_width(window: WebviewWindow, width: f64) -> tauri::Result<()> {
    if window.is_fullscreen()? || window.is_maximized()? {
        return Ok(());
    }
    let height = template(window.app_handle()).min_height.unwrap_or_default();
    let scale = window.scale_factor()?;
    let widens = window.inner_size()?.to_logical::<f64>(scale).width < width;
    window.set_min_size(Some(LogicalSize::new(width, height)))?;
    if let (true, Some(screen)) = (widens, window.current_monitor()?) {
        let at = window.outer_position()?.to_logical::<f64>(scale);
        let left = screen.position().to_logical::<f64>(scale).x;
        let right = left + screen.size().to_logical::<f64>(scale).width;
        if at.x + width > right {
            window.set_position(LogicalPosition::new((right - width).max(left), at.y))?;
        }
    }
    Ok(())
}

/// Opens `opening` in the window `into` if that one is blank, else as described on `Projects`.
pub fn open(app: &AppHandle, into: Option<String>, opening: Opening) -> tauri::Result<()> {
    let state = app.state::<Projects>();
    let mut projects = state.0.lock().unwrap();
    if let Some(label) = opening.path.as_ref().and_then(|path| projects.holding(path)) {
        // Open already: its window comes forward, or, still being made, shows itself.
        return app.get_webview_window(label).map_or(Ok(()), |window| bring_forward(&window));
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
/// and whether it is blank. Saved, it needs no copy any more.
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
    set_title_bar(&window, template(&app), &title, edited);
    let mut projects = projects.0.lock().unwrap();
    if !projects.openings.contains_key(window.label()) {
        projects.documents.insert(window.label().into(), Document { path, edited, typing: false, blank });
        if let Some(copies) = projects.copies.as_ref().filter(|_| !edited && !blank) {
            copies.delete(window.label());
        }
    }
    drop(projects);
    save_session(&app);
}

/// Something is being typed in the window (a cell…), or no longer: quitting then asks its
/// page, which keeps it first.
#[tauri::command]
pub fn set_typing(window: WebviewWindow, projects: State<Projects>, typing: bool) {
    if let Some(document) = projects.0.lock().unwrap().documents.get_mut(window.label()) {
        document.typing = typing;
    }
}

/// The window's project with its unsaved changes, as raw bytes: its recovery copy. Not
/// kept if the project was saved since.
#[tauri::command]
pub fn write_copy(window: WebviewWindow, projects: State<Projects>, request: Request) -> Result<(), String> {
    let InvokeBody::Raw(data) = request.body() else { return Err("expected raw bytes".into()) };
    let projects = projects.0.lock().unwrap();
    match &projects.copies {
        Some(copies) if projects.documents.get(window.label()).is_some_and(|d| d.edited) => {
            copies.write(window.label(), data)
        }
        _ => Ok(()),
    }
}

/// Shows in the Finder the copies Helix couldn't open.
#[tauri::command]
pub fn show_set_aside(projects: State<Projects>) {
    if let Some(copies) = &projects.0.lock().unwrap().copies {
        show_folder(&copies.set_aside());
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
        open(&app, Some(window.label().into()), Opening::project(path))
            .map_err(|e| OpenFailure::Failed { message: e.to_string() })?;
    }
    Ok(())
}

/// Whether another window holds the project file at `path`: Save As never saves over it.
#[tauri::command]
pub fn open_elsewhere(window: WebviewWindow, projects: State<Projects>, path: String) -> bool {
    projects.0.lock().unwrap().holding(&path).is_some_and(|label| label != window.label())
}

/// The sample project, which ships inside the app, opened as a new document.
#[tauri::command]
pub async fn open_sample(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    let path = app.path().resource_dir().map_err(|e| e.to_string())?.join("Helix Sample.hlx");
    let from = Some(path.to_string_lossy().into_owned());
    let opening = Opening { from, path: None, title: None, notice: None };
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
            let _ = open(&app, Some(into), Opening::project(path.to_string_lossy().into_owned()));
        }
    });
}

/// A window refused to close (its user chose Cancel): Helix doesn't quit after all.
#[tauri::command]
pub fn cancel_quit(app: AppHandle, projects: State<Projects>) {
    let mut projects = projects.0.lock().unwrap();
    projects.quitting = false;
    projects.relaunch = false;
    drop(projects);
    save_session(&app);
}

// ── Session ──────────────────────────────────────────────────────────────
// The project files still open when Helix quits, reopened at the next launch, each
// in its window (as Pages does). A project closed before quitting doesn't come back. Kept
// up to date as projects open and close, so a crash loses none of them, by the Helix that
// keeps the recovery copies alone: another running beside it leaves the list as it is.

/// One path per line, in Helix's data folder.
fn session_file(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_data_dir().ok().map(|dir| dir.join("open-projects"))
}

fn save_session(app: &AppHandle) {
    let state = app.state::<Projects>();
    let projects = state.0.lock().unwrap();
    if projects.copies.is_none() || projects.quitting {
        return; // quitting, its windows close one after the other: the session is what they were
    }
    let mut open: Vec<_> = projects.documents.iter().filter_map(|(label, d)| Some((label, d.path.as_ref()?))).collect();
    // In the order they were opened: "project-2" before "project-10".
    open.sort_by_key(|(label, _)| label.trim_start_matches("project-").parse::<u32>().unwrap_or(0));
    let text = open.iter().map(|(_, path)| path.as_str()).collect::<Vec<_>>().join("\n");
    if let Some(file) = session_file(app).filter(|file| !fs::read_to_string(file).is_ok_and(|was| was == text)) {
        let _ = file.parent().map(fs::create_dir_all);
        let _ = write_atomically(&file, text.as_bytes());
    }
}

/// Once per launch, before anything opens: the projects a crash left unsaved, each in a
/// window of the same name as the one that copied it, so that copy stays its own.
fn recover(app: &AppHandle) {
    let state = app.state::<Projects>();
    let mut projects = state.0.lock().unwrap();
    if std::mem::replace(&mut projects.recovered, true) {
        return;
    }
    projects.copies = app.path().app_data_dir().ok().and_then(|dir| Copies::open(dir.join("Recovery")));
    let left = projects.copies.as_ref().map(Copies::left).unwrap_or_default();
    let mut labels = Vec::new();
    for number in left {
        projects.count = number - 1;
        let opening = projects.copies.as_ref().and_then(|copies| copies.take(&format!("project-{number}")));
        labels.extend(opening.map(|copy| projects.reserve(Some(copy.into()))));
        projects.count = number;
    }
    drop(projects);
    for label in labels {
        let _ = build_window(app, label);
    }
}

/// Reopens the last session's projects that are still there, else a blank project. Like the
/// Finder's, each goes through `open`: a file already opened (Helix launched by opening it)
/// isn't opened twice. A project that can't be reopened never stops Helix.
pub fn restore_session(app: &AppHandle) {
    recover(app);
    let text = session_file(app).and_then(|file| fs::read_to_string(file).ok()).unwrap_or_default();
    for path in text.lines().filter(|path| Path::new(path).is_file()) {
        let _ = open(app, None, Opening::project(path.into()));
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

/// Starts Helix again, its recovery copies left to the new one.
pub fn restart(app: &AppHandle) {
    app.state::<Projects>().0.lock().unwrap().copies = None;
    os::restart(app);
}

/// Whether Helix, asked to quit, can end at once. With nothing to save, it can: a "not now"
/// would also cancel the logout, restart or shutdown that asks. Else the project windows
/// close: each asks about its unsaved changes, and once the last one is closed Helix ends
/// (see `window_closed`).
pub fn may_quit(app: &AppHandle) -> bool {
    let state = app.state::<Projects>();
    if state.0.lock().unwrap().documents.values().any(|d| d.edited || d.typing) {
        return !close_projects(app, false);
    }
    start_quitting(app);
    let projects = state.0.lock().unwrap();
    if let Some(copies) = &projects.copies {
        projects.documents.keys().for_each(|label| copies.put_back(label));
    }
    true
}

/// The session saved as it is now, then kept: the windows about to close leave it as it was.
fn start_quitting(app: &AppHandle) {
    save_session(app);
    app.state::<Projects>().0.lock().unwrap().quitting = true;
}

/// Helix ▸ Quit Helix where the system doesn't ask Helix first (macOS does: `os::setup`).
#[tauri::command]
pub fn quit(app: AppHandle) {
    if may_quit(&app) {
        app.exit(0);
    }
}

/// Files opened from the Finder (a double-click, Open With, a drop on the Dock icon), each
/// as `open` decides.
pub fn open_files(app: &AppHandle, paths: Vec<std::path::PathBuf>) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        recover(&app);
        for path in paths {
            let into = front_window(&app).map(|w| w.label().to_string());
            let path = path.to_string_lossy().into_owned();
            let _ = open(&app, into, Opening::project(path));
        }
    });
}

/// A project window closed: once it was the last, Helix ends if quitting, starts again
/// after an update, or stays open (the engine window then sets the menu bar).
pub fn window_closed(app: &AppHandle, label: &str) {
    let last = !project_windows(app).iter().any(|w| w.label() != label);
    // Where Helix ends with its last window, closing it is quitting: its project comes back.
    if last && os::ENDS_WITH_LAST_WINDOW {
        start_quitting(app);
    }
    let state = app.state::<Projects>();
    let mut projects = state.0.lock().unwrap();
    let edited = projects.documents.remove(label).is_some_and(|d| d.edited);
    projects.openings.remove(label);
    projects.pages.remove(label);
    if let Some(copies) = &projects.copies {
        if edited {
            copies.delete(label); // its user chose not to keep its changes
        } else {
            copies.put_back(label);
        }
    }
    let (quitting, relaunch) = (projects.quitting, projects.relaunch);
    drop(projects);
    save_session(app);
    if last {
        if relaunch {
            restart(app);
        } else if quitting {
            app.exit(0);
        } else {
            let _ = app.emit_to("engine", "no-windows", ());
        }
    }
}

// Unix only: a link on Windows needs rights a test may not have.
#[cfg(all(test, unix))]
mod tests {
    use super::{Opening, ProjectWindows};
    use std::{fs, os::unix::fs::symlink};

    #[test]
    fn a_file_open_is_found_however_it_is_written() {
        let dir = std::env::temp_dir().join(format!("helix-open-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let at = |name: &str| dir.join(name).to_string_lossy().into_owned();
        fs::write(at("Data.hlx"), "").unwrap();
        fs::write(at("Other.hlx"), "").unwrap();
        symlink(at("Data.hlx"), at("Link.hlx")).unwrap();
        let mut windows = ProjectWindows::default();
        let label = windows.reserve(Some(Opening::project(at("Data.hlx"))));
        assert_eq!(windows.holding(&at("Data.hlx")), Some(&label));
        assert_eq!(windows.holding(&at("Link.hlx")), Some(&label));
        assert_eq!(windows.holding(&at("Other.hlx")), None);
        assert_eq!(windows.holding(&at("New.hlx")), None);
        fs::remove_dir_all(&dir).unwrap();
    }
}
