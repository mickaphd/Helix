// A PDF of what Helix draws (a graph, a figure's page), made by macOS: its SVG laid out in
// a WebKit view of its printed size, off screen, which WebKit writes as a PDF (vectors and
// texts kept, fonts embedded); PDFKit then names Helix and its version as its creator.
use block2::RcBlock;
use objc2::rc::{Allocated, Retained};
use objc2::runtime::{AnyObject, NSObject};
use objc2::{class, define_class, msg_send, AnyThread, DefinedClass, Message};
use objc2_foundation::{NSPoint, NSRect, NSSize};
use std::cell::Cell;
use std::sync::mpsc::{channel, Sender};
use std::time::Duration;
use tauri::{ipc::Response, AppHandle};

#[link(name = "PDFKit", kind = "framework")]
unsafe extern "C" {}

/// The PDF's bytes, or none when macOS couldn't make it.
type Made = Option<Vec<u8>>;

struct Pending {
    web: Retained<AnyObject>,
    creator: String,
    done: Cell<Option<Sender<Made>>>,
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements, and `Loader` doesn't implement Drop.
    #[unsafe(super(NSObject))]
    #[name = "HelixPDFLoader"] // a name no framework's class has
    #[ivars = Pending]
    struct Loader;

    impl Loader {
        /// The page laid out: WebKit writes it as a PDF.
        #[unsafe(method(webView:didFinishNavigation:))]
        fn finished(&self, _web: *mut AnyObject, _navigation: *mut AnyObject) {
            let Some(done) = self.ivars().done.take() else { return };
            let me = self.retain(); // the completion keeps the view until it has run
            let creator = self.ivars().creator.clone();
            let completion = RcBlock::new(move |data: *mut AnyObject, _error: *mut AnyObject| {
                let _ = &me;
                let _ = done.send(unsafe { with_creator(data, &creator) });
            });
            unsafe {
                drop(Retained::from_raw(self as *const Self as *mut Self)); // held since `load`
                let _: () = msg_send![&*self.ivars().web, createPDFWithConfiguration: std::ptr::null_mut::<AnyObject>(), completionHandler: &*completion];
            }
        }
    }
);

/// `text` as an NSString.
unsafe fn ns_string(text: &str) -> Option<Retained<AnyObject>> {
    let string: Allocated<AnyObject> = msg_send![class!(NSString), alloc];
    msg_send![string, initWithBytes: text.as_ptr().cast::<std::ffi::c_void>(), length: text.len(), encoding: 4usize]
    // UTF-8
}

/// The PDF in `data` (an NSData) with `creator` as its creator, as bytes.
unsafe fn with_creator(data: *mut AnyObject, creator: &str) -> Made {
    let document: Allocated<AnyObject> = msg_send![class!(PDFDocument), alloc];
    let document: Option<Retained<AnyObject>> = msg_send![document, initWithData: data.as_ref()?];
    let document = document?;
    let attributes: Retained<AnyObject> = msg_send![class!(NSMutableDictionary), new];
    let written: *mut AnyObject = msg_send![&*document, documentAttributes];
    if let Some(written) = written.as_ref() {
        let _: () = msg_send![&*attributes, addEntriesFromDictionary: written];
    }
    let _: () = msg_send![&*attributes, setObject: &*ns_string(creator)?, forKey: &*ns_string("Creator")?];
    let _: () = msg_send![&*document, setDocumentAttributes: &*attributes];
    let bytes: *mut AnyObject = msg_send![&*document, dataRepresentation];
    let bytes = bytes.as_ref()?;
    let length: usize = msg_send![bytes, length];
    let start: *const u8 = msg_send![bytes, bytes];
    Some(std::slice::from_raw_parts(start, length).to_vec())
}

/// Lays out `svg` alone on a page of `width` × `height` points, its scripts off; `done` is
/// told the PDF made of it.
unsafe fn load(svg: &str, width: f64, height: f64, creator: String, done: Sender<Made>) {
    let page = format!(
        "<!DOCTYPE html><html><head><style>html,body{{margin:0}}svg{{display:block}}</style></head><body>{svg}</body></html>"
    );
    let Some(html) = ns_string(&page) else { return };
    let configuration: Retained<AnyObject> = msg_send![class!(WKWebViewConfiguration), new];
    let preferences: *mut AnyObject = msg_send![&*configuration, defaultWebpagePreferences];
    let _: () = msg_send![preferences, setAllowsContentJavaScript: false];
    let frame = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(width, height));
    let web: Allocated<AnyObject> = msg_send![class!(WKWebView), alloc];
    let web: Retained<AnyObject> = msg_send![web, initWithFrame: frame, configuration: &*configuration];
    let loader = Loader::alloc().set_ivars(Pending { web: web.clone(), creator, done: Cell::new(Some(done)) });
    let loader: Retained<Loader> = msg_send![super(loader), init];
    let _: () = msg_send![&*web, setNavigationDelegate: &*loader];
    let _: *mut AnyObject = msg_send![&*web, loadHTMLString: &*html, baseURL: std::ptr::null_mut::<AnyObject>()];
    let _ = Retained::into_raw(loader); // the view holds its delegate weakly: released once laid out
}

/// The PDF of `svg`, a page of `width` × `height` points.
#[tauri::command]
pub async fn pdf_of(app: AppHandle, svg: String, width: f64, height: f64) -> Result<Response, String> {
    let creator = format!("Helix {}", app.package_info().version);
    let (done, made) = channel();
    app.run_on_main_thread(move || unsafe { load(&svg, width, height, creator, done) }).map_err(|e| e.to_string())?;
    let made = tauri::async_runtime::spawn_blocking(move || made.recv_timeout(Duration::from_secs(30)).ok().flatten());
    made.await.ok().flatten().map(Response::new).ok_or_else(|| "macOS couldn't make the PDF.".into())
}
