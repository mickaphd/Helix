// The pages Helix opens in the default browser.
use crate::os::open_url;

/// Helix's website, GitHub page, releases or Buy Me a Coffee page: fixed addresses, so the
/// page can't open anything else.
#[tauri::command]
pub fn open_link(link: String) {
    open_url(match link.as_str() {
        "website" => c"https://www.helix-desktop.com",
        "github" => c"https://github.com/mickaphd/Helix",
        "releases" => c"https://github.com/mickaphd/Helix/releases/latest",
        "coffee" => c"https://buymeacoffee.com/mickaphd",
        _ => return,
    });
}
