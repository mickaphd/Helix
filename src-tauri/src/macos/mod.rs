// Everything Helix asks of macOS itself, and the only place that does: quitting, files
// opened from the Finder, the Dock, a file replaced, the accent color, the clipboard's text
// for a command of Helix's own, the spinning wheel, links opened in the browser, Helix's own
// menu pictures kept visible, the title bar, the window's zoom, and PDFs (pdf.rs). The rest
// of the shell calls it `os` (main.rs): another system would be a folder of its own beside
// this one, offering the same functions.
pub mod pdf;

use crate::projects;
use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject, Bool, Imp, Sel};
use objc2::Message;
use objc2_foundation::{NSPoint, NSRect, NSSize};
use std::{
    ffi::{CStr, CString},
    fs,
    os::unix::{ffi::OsStrExt, fs::MetadataExt, process::CommandExt},
    path::Path,
    process::Command,
    sync::OnceLock,
    time::Instant,
};
use tauri::{utils::config::WindowConfig, AppHandle, Manager, RunEvent, Url, WebviewWindow};
use tauri_plugin_updater::Update;

/// Helix as Tauri starts it: macOS keeps one Helix by itself.
pub fn builder() -> tauri::Builder<tauri::Wry> {
    tauri::Builder::default()
}

/// Before any window opens.
pub fn setup(app: &AppHandle) {
    ask_before_quitting(app);
    show_menu_pictures();
}

/// What only macOS tells an app: files opened from the Finder, a click on the Dock icon.
pub fn on_event(app: &AppHandle, event: RunEvent) {
    match event {
        RunEvent::Opened { urls } => {
            projects::open_files(app, urls.iter().filter_map(|url| url.to_file_path().ok()).collect())
        }
        // With every window in the Dock, one comes back; with none open, a new project.
        RunEvent::Reopen { has_visible_windows: false, .. } => {
            if let Some(window) = projects::front_window(app) {
                let _ = projects::bring_forward(&window);
                return;
            }
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = projects::new_window(&app, None);
            });
        }
        _ => {}
    }
}

/// Quitting (Helix ▸ Quit, the Dock, the app switcher, logout) asks the app delegate
/// `applicationShouldTerminate:`, which tao doesn't answer, so Helix would quit
/// without asking to save: it answers as `projects::may_quit` says.
fn ask_before_quitting(app: &AppHandle) {
    static APP: OnceLock<AppHandle> = OnceLock::new();
    // NSTerminateNow (1), or NSTerminateCancel (0) while windows are closing.
    extern "C-unwind" fn should_terminate(_: &AnyObject, _: Sel, _: &AnyObject) -> usize {
        APP.get().is_none_or(projects::may_quit).into()
    }
    let _ = APP.set(app.clone());
    unsafe {
        let imp: Imp = std::mem::transmute(should_terminate as extern "C-unwind" fn(_, _, _) -> _);
        add_delegate_method(objc2::sel!(applicationShouldTerminate:), imp, c"Q@:@");
    }
}

/// Whether `url` is Helix's own page, as macOS serves it.
pub fn is_own_page(url: &Url) -> bool {
    url.scheme() == "tauri"
}

/// A project window as tauri.conf.json makes it: see-through, over macOS's frosted ground.
pub fn window_look(config: WindowConfig) -> WindowConfig {
    config
}

/// Whether Helix ends with its last project window: no, it stays open, as Pages does, its
/// menu bar the engine's.
pub const ENDS_WITH_LAST_WINDOW: bool = false;

/// Puts a downloaded update in place of this Helix, which goes on until it is started again.
pub fn install(update: Update, bytes: Vec<u8>) -> tauri_plugin_updater::Result<()> {
    update.install(bytes)
}

/// Starts Helix again once this one has ended. Tauri's own restart opens the new one while
/// this one still runs: a second icon in the Dock, beside the one kept there.
pub fn restart(app: &AppHandle) {
    let this = tauri::process::current_binary(&app.env()).ok();
    let bundle = this.as_ref().and_then(|file| file.ancestors().find(|dir| dir.extension() == Some("app".as_ref())));
    let Some(bundle) = bundle else { app.restart() }; // `npm run dev`
    let wait = r#"while kill -0 "$0" 2>/dev/null; do sleep 0.2; done; sleep 0.2; open "$1""#;
    // In a group of its own: macOS ends an app's with it.
    let waiting = Command::new("/bin/sh")
        .args(["-c", wait, &std::process::id().to_string()])
        .arg(bundle)
        .process_group(0)
        .spawn();
    match waiting {
        Ok(_) => app.exit(0),
        Err(_) => app.restart(),
    }
}

/// Whether two paths are one file, however they are written (another case, a link).
pub fn same_file(a: &str, b: &str) -> bool {
    let id = |path| fs::metadata(path).ok().map(|m| (m.dev(), m.ino()));
    a == b || id(a).is_some_and(|a| Some(a) == id(b))
}

/// `text` as an NSString.
unsafe fn ns_string(text: &CStr) -> *mut AnyObject {
    objc2::msg_send![objc2::class!(NSString), stringWithUTF8String: text.as_ptr()]
}

/// The NSURL of the file at `path`.
unsafe fn file_url(path: &Path) -> Option<*mut AnyObject> {
    let path = CString::new(path.as_os_str().as_bytes()).ok()?;
    Some(objc2::msg_send![objc2::class!(NSURL), fileURLWithPath: ns_string(&path)])
}

/// Puts the file `new` in place of `old`, which keeps its Finder tags, rights and creation
/// date (`replaceItemAtURL`). False if macOS couldn't: `old` is then as it was.
pub fn replace_file(old: &Path, new: &Path) -> bool {
    unsafe {
        let (Some(old), Some(new)) = (file_url(old), file_url(new)) else { return false };
        let manager: *mut AnyObject = objc2::msg_send![objc2::class!(NSFileManager), defaultManager];
        let none = std::ptr::null_mut::<AnyObject>();
        let unread = std::ptr::null_mut::<*mut AnyObject>(); // the resulting URL, the error
        objc2::msg_send![manager, replaceItemAtURL: old, withItemAtURL: new, backupItemName: none, options: 0usize, resultingItemURL: unread, error: unread]
    }
}

/// Gives the app delegate the method `selector` (`imp`, of Objective-C `types`): how Helix
/// answers what tao, which made the delegate, doesn't.
unsafe fn add_delegate_method(selector: Sel, imp: Imp, types: &CStr) {
    let ns_app: *mut AnyObject = objc2::msg_send![objc2::class!(NSApplication), sharedApplication];
    add_method(objc2::msg_send![ns_app, delegate], selector, imp, types);
}

/// Gives the class of `object` a method of Helix's own.
unsafe fn add_method(object: *mut AnyObject, selector: Sel, imp: Imp, types: &CStr) {
    let Some(object) = object.as_ref() else { return };
    let class = object.class() as *const AnyClass as *mut AnyClass;
    objc2::ffi::class_addMethod(class, selector, imp, types.as_ptr());
}

/// A project window just built: it zooms (a double-click on its toolbar, Window ▸ Zoom) with
/// its page kept to its edges. AppKit's own animation keeps the app busy until its end: the page stayed as it was,
/// its right panel far from the window's edge, then jumped. So Helix answers for its windows
/// what AppKit asks (`setFrame:display:animate:`), step by step (`zoom_step`).
pub fn window_built(window: &WebviewWindow) {
    extern "C-unwind" fn set_frame(window: &AnyObject, _: Sel, to: NSRect, display: Bool, animate: Bool) {
        unsafe {
            match page_of(window) {
                Some(page) if animate.as_bool() => {
                    let from: NSRect = objc2::msg_send![window, frame];
                    let _: () = objc2::msg_send![&*page, setAutoresizingMask: 0usize];
                    // The page may be drawn wider than its view for a moment, as the window narrows.
                    let _: () = objc2::msg_send![&*page, setClipsToBounds: false];
                    let layer: *mut AnyObject = objc2::msg_send![&*page, layer];
                    let layers: *mut AnyObject = objc2::msg_send![layer, sublayers];
                    let count: usize = objc2::msg_send![layers, count];
                    for i in 0..count {
                        let layer: *mut AnyObject = objc2::msg_send![layers, objectAtIndex: i];
                        let _: () = objc2::msg_send![layer, setMasksToBounds: false];
                    }
                    zoom_step(window.retain(), page, from, to, Instant::now());
                }
                _ => {
                    objc2::msg_send![super(window, objc2::class!(NSWindow)), setFrame: to, display: display, animate: animate]
                }
            }
        }
    }
    // A zoom asked during one is left out: AppKit would take the window's size on its way for
    // the one to come back to.
    extern "C-unwind" fn zoom(window: &AnyObject, _: Sel, sender: *mut AnyObject) {
        unsafe {
            let zooming = page_of(window).is_some_and(|page| {
                let mask: usize = objc2::msg_send![&*page, autoresizingMask];
                mask == 0
            });
            if !zooming {
                let _: () = objc2::msg_send![super(window, objc2::class!(NSWindow)), zoom: sender];
            }
        }
    }
    let Ok(ns_window) = window.ns_window() else { return };
    unsafe {
        let imp: Imp = std::mem::transmute(set_frame as extern "C-unwind" fn(_, _, _, _, _));
        let types = c"v@:{CGRect={CGPoint=dd}{CGSize=dd}}BB";
        add_method(ns_window.cast(), objc2::sel!(setFrame:display:animate:), imp, types);
        let imp: Imp = std::mem::transmute(zoom as extern "C-unwind" fn(_, _, _));
        add_method(ns_window.cast(), objc2::sel!(zoom:), imp, c"v@:@");
    }
}

/// The web view of a window: the one of its views that says when its page is drawn.
unsafe fn page_of(window: &AnyObject) -> Option<Retained<AnyObject>> {
    let content: *mut AnyObject = objc2::msg_send![window, contentView];
    let views: *mut AnyObject = objc2::msg_send![content, subviews];
    let count: usize = objc2::msg_send![views, count];
    (0..count).find_map(|i| {
        let view: *mut AnyObject = objc2::msg_send![views, objectAtIndex: i];
        let says: bool = objc2::msg_send![view, respondsToSelector: objc2::sel!(_doAfterNextPresentationUpdate:)];
        if says {
            Retained::retain(view)
        } else {
            None
        }
    })
}

/// One step of a zoom: the page takes its next size, and the window follows as soon as it is
/// drawn, so both show at once; then the next step, until `to`.
unsafe fn zoom_step(window: Retained<AnyObject>, page: Retained<AnyObject>, from: NSRect, to: NSRect, start: Instant) {
    const SECONDS: f64 = 0.25; // AppKit's own takes about 0.35
    const AHEAD: f64 = 0.016; // a step shows a frame later
    let done = ((start.elapsed().as_secs_f64() + AHEAD) / SECONDS).min(1.0);
    let eased = done * done * (3.0 - 2.0 * done);
    let between = |a: f64, b: f64| (a + (b - a) * eased).round();
    let size = NSSize::new(between(from.size.width, to.size.width), between(from.size.height, to.size.height));
    let origin = NSPoint::new(between(from.origin.x, to.origin.x), between(from.origin.y, to.origin.y));
    let next = if done < 1.0 { NSRect::new(origin, size) } else { to };
    let content: *mut AnyObject = objc2::msg_send![&*window, contentView];
    let bounds: NSRect = objc2::msg_send![content, bounds];
    // Its top stays at the window's.
    let frame = NSRect::new(NSPoint::new(0.0, bounds.size.height - next.size.height), next.size);
    let _: () = objc2::msg_send![&*page, setFrame: frame];
    let view = page.clone();
    let drawn = RcBlock::new(move || {
        let _: () = objc2::msg_send![&*window, setFrame: next, display: true];
        let content: *mut AnyObject = objc2::msg_send![&*window, contentView];
        let bounds: NSRect = objc2::msg_send![content, bounds];
        let _: () = objc2::msg_send![&*page, setFrame: bounds];
        if done < 1.0 {
            zoom_step(window.clone(), page.clone(), from, to, start);
        } else {
            // NSViewWidthSizable | NSViewHeightSizable: it follows the window again.
            let _: () = objc2::msg_send![&*page, setAutoresizingMask: 18usize];
        }
    });
    let _: () = objc2::msg_send![&*view, _doAfterNextPresentationUpdate: &*drawn];
}

/// Hands Helix's recent projects (newest first) to macOS, which lists them in the
/// Dock icon's Open Recent menu. The system list is rebuilt to match File ▸ Open Recent.
#[tauri::command]
pub fn set_recent_documents(app: AppHandle, paths: Vec<String>) {
    let _ = app.run_on_main_thread(move || unsafe {
        let controller: *mut AnyObject =
            objc2::msg_send![objc2::class!(NSDocumentController), sharedDocumentController];
        let _: () = objc2::msg_send![controller, clearRecentDocuments: std::ptr::null_mut::<AnyObject>()];
        for path in paths.iter().rev() {
            let Some(url) = file_url(Path::new(path)) else { continue };
            let _: () = objc2::msg_send![controller, noteNewRecentDocumentURL: url];
        }
    });
}

/// The accent color chosen in System Settings ▸ Appearance, as `#RRGGBB`: what Helix
/// highlights with (selections, focus, buttons), as every Mac app does.
#[tauri::command]
pub fn accent_color() -> Option<String> {
    unsafe {
        let color: *mut AnyObject = objc2::msg_send![objc2::class!(NSColor), controlAccentColor];
        let space: *mut AnyObject = objc2::msg_send![objc2::class!(NSColorSpace), sRGBColorSpace];
        let rgb: *mut AnyObject = objc2::msg_send![color.as_ref()?, colorUsingColorSpace: space];
        let rgb = rgb.as_ref()?;
        let channel = |c: f64| (c.clamp(0.0, 1.0) * 255.0).round() as u8;
        let (r, g, b): (f64, f64, f64) = (
            objc2::msg_send![rgb, redComponent],
            objc2::msg_send![rgb, greenComponent],
            objc2::msg_send![rgb, blueComponent],
        );
        Some(format!("#{:02X}{:02X}{:02X}", channel(r), channel(g), channel(b)))
    }
}

/// The text on the clipboard, if it holds some: what a command of Helix's own reads (Paste
/// Column Names), which the web view could only do after asking, unlike a paste.
#[tauri::command]
pub fn clipboard_text() -> Option<String> {
    unsafe {
        let board: *mut AnyObject = objc2::msg_send![objc2::class!(NSPasteboard), generalPasteboard];
        let text: *mut AnyObject =
            objc2::msg_send![board.as_ref()?, stringForType: ns_string(c"public.utf8-plain-text")];
        let utf8: *const std::ffi::c_char = objc2::msg_send![text.as_ref()?, UTF8String];
        (!utf8.is_null()).then(|| CStr::from_ptr(utf8).to_string_lossy().into_owned())
    }
}

/// macOS's own spinning wheel over a project window while an analysis runs, centered
/// `at` (x, y in points from the window's top left); `None` takes it away.
#[tauri::command]
pub fn set_spinner(window: WebviewWindow, at: Option<(f64, f64)>) {
    let _ = window.clone().run_on_main_thread(move || unsafe {
        let Ok(ns_window) = window.ns_window() else { return };
        let content: *mut AnyObject = objc2::msg_send![ns_window.cast::<AnyObject>(), contentView];
        if content.is_null() {
            return;
        }
        let views: *mut AnyObject = objc2::msg_send![content, subviews];
        let count: usize = objc2::msg_send![views, count];
        for i in 0..count {
            let view: *mut AnyObject = objc2::msg_send![views, objectAtIndex: i];
            let spinning: bool = objc2::msg_send![view, isKindOfClass: objc2::class!(NSProgressIndicator)];
            if spinning {
                let _: () = objc2::msg_send![view, removeFromSuperview];
            }
        }
        let Some((x, y)) = at else { return };
        let spinner: *mut AnyObject = objc2::msg_send![objc2::class!(NSProgressIndicator), new];
        let _: () = objc2::msg_send![spinner, setStyle: 1usize]; // NSProgressIndicatorStyleSpinning
        let _: () = objc2::msg_send![spinner, setTranslatesAutoresizingMaskIntoConstraints: false];
        let _: () = objc2::msg_send![content, addSubview: spinner];
        let _: () = objc2::msg_send![spinner, release]; // the window keeps it
        for (center, edge, offset) in [
            (objc2::sel!(centerXAnchor), objc2::sel!(leftAnchor), x),
            (objc2::sel!(centerYAnchor), objc2::sel!(topAnchor), y),
        ] {
            let center: *mut AnyObject = objc2::msg_send![spinner, performSelector: center];
            let edge: *mut AnyObject = objc2::msg_send![content, performSelector: edge];
            let placed: *mut AnyObject = objc2::msg_send![center, constraintEqualToAnchor: edge, constant: offset];
            let _: () = objc2::msg_send![placed, setActive: true];
        }
        let _: () = objc2::msg_send![spinner, startAnimation: std::ptr::null::<AnyObject>()];
    });
}

/// Shows a folder in the Finder.
pub fn show_folder(path: &Path) {
    unsafe {
        let Some(url) = file_url(path) else { return };
        let workspace: *mut AnyObject = objc2::msg_send![objc2::class!(NSWorkspace), sharedWorkspace];
        let _: bool = objc2::msg_send![workspace, openURL: url];
    }
}

/// Opens `url` in the default browser.
pub fn open_url(url: &CStr) {
    unsafe {
        let url: *mut AnyObject = objc2::msg_send![objc2::class!(NSURL), URLWithString: ns_string(url)];
        let workspace: *mut AnyObject = objc2::msg_send![objc2::class!(NSWorkspace), sharedWorkspace];
        let _: bool = objc2::msg_send![workspace, openURL: url];
    }
}

/// macOS 27 hides menu items' pictures unless told to show them. Helix's own (a
/// palette's band, a color's swatch) are what their item says, so they stay; the
/// system's symbols (template images) keep macOS's choice. A menu of pictures alone
/// (swatches, shapes) drops the column kept for check marks, so it is no wider than
/// they are. Set as each item is added, before any menu shows.
fn show_menu_pictures() {
    extern "C-unwind" fn item_added(_: &AnyObject, _: Sel, note: &AnyObject) {
        unsafe {
            let menu: *mut AnyObject = objc2::msg_send![note, object];
            let Some(menu) = menu.as_ref() else { return };
            let count: isize = objc2::msg_send![menu, numberOfItems];
            let mut pictures_only = true;
            for i in 0..count {
                let item: *mut AnyObject = objc2::msg_send![menu, itemAtIndex: i];
                let separator: bool = objc2::msg_send![item, isSeparatorItem];
                if separator {
                    continue;
                }
                let title: *mut AnyObject = objc2::msg_send![item, title];
                let title_length: usize = objc2::msg_send![title, length];
                let image: *mut AnyObject = objc2::msg_send![item, image];
                pictures_only &= title_length == 0 && !image.is_null();
                let Some(image) = image.as_ref() else { continue };
                let template: bool = objc2::msg_send![image, isTemplate];
                let can: bool = objc2::msg_send![item, respondsToSelector: objc2::sel!(setPreferredImageVisibility:)];
                if !template && can {
                    // NSMenuItemImageVisibility.visible
                    let _: () = objc2::msg_send![item, setPreferredImageVisibility: 1isize];
                }
            }
            if pictures_only {
                let _: () = objc2::msg_send![menu, setShowsStateColumn: false];
            }
        }
    }
    unsafe {
        let imp: Imp = std::mem::transmute(item_added as extern "C-unwind" fn(_, _, _));
        add_delegate_method(objc2::sel!(helixMenuItemAdded:), imp, c"v@:@");
        let ns_app: *mut AnyObject = objc2::msg_send![objc2::class!(NSApplication), sharedApplication];
        let delegate: *mut AnyObject = objc2::msg_send![ns_app, delegate];
        let name = ns_string(c"NSMenuDidAddItemNotification");
        let center: *mut AnyObject = objc2::msg_send![objc2::class!(NSNotificationCenter), defaultCenter];
        let _: () = objc2::msg_send![center, addObserver: delegate, selector: objc2::sel!(helixMenuItemAdded:), name: name, object: std::ptr::null_mut::<AnyObject>()];
    }
}

/// The window's title and its unsaved-changes dot, each set only when it changes. Either
/// puts the traffic lights back where AppKit keeps them, and Tauri moves them back only at
/// the next redraw (they jumped on each ⌘S): so they are placed again at once, where `config`
/// says (`trafficLightPosition`, in points), as Tauri places them.
pub fn set_title_bar(window: &WebviewWindow, config: &WindowConfig, title: &str, edited: bool) {
    let Some(at) = &config.traffic_light_position else { return };
    let Ok(ns_window) = window.ns_window() else { return };
    let title = CString::new(title.replace('\0', "")).unwrap_or_default();
    unsafe {
        let ns_window = ns_window.cast::<AnyObject>();
        let title = ns_string(&title);
        let shown: *mut AnyObject = objc2::msg_send![ns_window, title];
        let same: bool = objc2::msg_send![shown, isEqualToString: title];
        let was: bool = objc2::msg_send![ns_window, isDocumentEdited];
        if same && was == edited {
            return;
        }
        if !same {
            let _: () = objc2::msg_send![ns_window, setTitle: title];
        }
        if was != edited {
            let _: () = objc2::msg_send![ns_window, setDocumentEdited: edited];
        }
        // Close, minimize and zoom (NSWindowButton 0, 1, 2), and the title bar holding them.
        let buttons: [*mut AnyObject; 3] = [0usize, 1, 2].map(|b| objc2::msg_send![ns_window, standardWindowButton: b]);
        if buttons.iter().any(|b| b.is_null()) {
            return;
        }
        let holder: *mut AnyObject = objc2::msg_send![buttons[0], superview];
        let bar: *mut AnyObject = objc2::msg_send![holder, superview];
        let close: NSRect = objc2::msg_send![buttons[0], frame];
        let minimize: NSRect = objc2::msg_send![buttons[1], frame];
        let window_frame: NSRect = objc2::msg_send![ns_window, frame];
        let mut bar_frame: NSRect = objc2::msg_send![bar, frame];
        bar_frame.size.height = close.size.height + at.y;
        bar_frame.origin.y = window_frame.size.height - bar_frame.size.height;
        let _: () = objc2::msg_send![bar, setFrame: bar_frame];
        let step = minimize.origin.x - close.origin.x;
        for (i, button) in buttons.into_iter().enumerate() {
            let frame: NSRect = objc2::msg_send![button, frame];
            let _: () = objc2::msg_send![button, setFrameOrigin: NSPoint::new(at.x + i as f64 * step, frame.origin.y)];
        }
    }
}
