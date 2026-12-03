// What a web page can't do on its own on macOS: the Dock's recent projects, the accent
// color, the clipboard's text for a command of Helix's own, the spinning wheel, links
// opened in the browser, Helix's own menu pictures kept visible, and the title bar.
use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
use objc2_foundation::{NSPoint, NSRect};
use std::ffi::{CStr, CString};
use tauri::{AppHandle, WebviewWindow};

/// `text` as an NSString.
unsafe fn ns_string(text: &CStr) -> *mut AnyObject {
    objc2::msg_send![objc2::class!(NSString), stringWithUTF8String: text.as_ptr()]
}

/// Gives the app delegate the method `selector` (`imp`, of Objective-C `types`): how Helix
/// answers what tao, which made the delegate, doesn't.
pub unsafe fn add_delegate_method(selector: Sel, imp: Imp, types: &CStr) {
    let ns_app: *mut AnyObject = objc2::msg_send![objc2::class!(NSApplication), sharedApplication];
    let delegate: *mut AnyObject = objc2::msg_send![ns_app, delegate];
    let Some(delegate) = delegate.as_ref() else { return };
    let class = delegate.class() as *const AnyClass as *mut AnyClass;
    objc2::ffi::class_addMethod(class, selector, imp, types.as_ptr());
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
            let Ok(path) = std::ffi::CString::new(path.as_str()) else { continue };
            let url: *mut AnyObject = objc2::msg_send![objc2::class!(NSURL), fileURLWithPath: ns_string(&path)];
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

/// Helix's website, GitHub page, releases or Buy Me a Coffee page, in the default
/// browser: fixed addresses, so the page can't open anything else.
#[tauri::command]
pub fn open_link(link: String) {
    let url = match link.as_str() {
        "website" => c"https://www.helix-desktop.com",
        "github" => c"https://github.com/mickaphd/Helix",
        "releases" => c"https://github.com/mickaphd/Helix/releases/latest",
        "coffee" => c"https://buymeacoffee.com/mickaphd",
        _ => return,
    };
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
pub fn show_menu_pictures() {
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
/// the next redraw (they jumped on each ⌘S): so they are placed again at once, `at` (x, y in
/// points: `trafficLightPosition`), as Tauri places them.
pub fn set_title_bar(window: &WebviewWindow, title: &str, edited: bool, (x, y): (f64, f64)) {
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
        bar_frame.size.height = close.size.height + y;
        bar_frame.origin.y = window_frame.size.height - bar_frame.size.height;
        let _: () = objc2::msg_send![bar, setFrame: bar_frame];
        let step = minimize.origin.x - close.origin.x;
        for (i, button) in buttons.into_iter().enumerate() {
            let frame: NSRect = objc2::msg_send![button, frame];
            let _: () = objc2::msg_send![button, setFrameOrigin: NSPoint::new(x + i as f64 * step, frame.origin.y)];
        }
    }
}
