// Helix's native shell: the project windows showing the web app (src/), a hidden
// window running R (src/engine.ts), and the few things a web page can't do on its
// own. See src/native.ts for the other side. One module per part: the project windows
// and quitting (projects), the copies of unsaved ones (recovery), files, links, updates, the
// R engine, and the system's own features (os): a folder per system: macos/, windows/.

// On Windows, no console window beside Helix's (nothing on other systems).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod files;
mod links;
#[cfg_attr(target_os = "macos", path = "macos/mod.rs")]
#[cfg_attr(target_os = "windows", path = "windows/mod.rs")]
mod os;
mod projects;
mod r_engine;
mod recovery;
mod updates;

use tauri::{RunEvent, WindowEvent};
use tauri_plugin_window_state::StateFlags;

fn main() {
    os::builder()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            // All project windows share one remembered frame, which the first one opens in. A
            // new window shows itself once in its place (`build_window`).
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all() - StateFlags::VISIBLE - StateFlags::DECORATIONS)
                .with_denylist(&["engine"])
                .map_label(|label| if projects::is_project(label) { "project" } else { label })
                .build(),
        )
        .manage(projects::Projects::default())
        .manage(r_engine::REngine::default())
        .manage(updates::Found::default())
        .setup(|app| {
            os::setup(app.handle());
            projects::restore_session(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            projects::take_opening,
            projects::set_document,
            projects::open_projects,
            projects::open_elsewhere,
            projects::set_typing,
            projects::fills_screen,
            projects::set_min_width,
            projects::write_copy,
            projects::show_set_aside,
            projects::open_sample,
            projects::new_project,
            projects::choose_project,
            projects::cancel_quit,
            projects::quit,
            files::read_text,
            files::first_found,
            files::read_image,
            files::write_file,
            files::read_my_palettes,
            files::write_my_palettes,
            links::open_link,
            os::set_recent_documents,
            os::accent_color,
            os::clipboard_text,
            os::set_spinner,
            os::pdf::pdf_of,
            updates::first_launch_check,
            updates::check_update,
            updates::install_update,
            r_engine::eval_r,
            r_engine::r_result,
            r_engine::r_ready
        ])
        .build(tauri::generate_context!())
        .expect("failed to start Helix")
        .run(|app, event| match event {
            RunEvent::WindowEvent { label, event: WindowEvent::Destroyed, .. } if projects::is_project(&label) => {
                projects::window_closed(app, &label)
            }
            event => os::on_event(app, event),
        });
}
