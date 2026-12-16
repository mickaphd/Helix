// Helix's native shell: the project windows showing the web app (src/), a hidden
// window running R (src/engine.ts), and the few things a web page can't do on its
// own. See src/native.ts for the other side. One module per part: the project windows
// and quitting (projects), the copies of unsaved ones (recovery), files, macOS's own features (macos), PDFs, updates, the R engine.
mod files;
mod macos;
mod pdf;
mod projects;
mod r_engine;
mod recovery;
mod updates;

use tauri::{RunEvent, WindowEvent};

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            // All project windows share one remembered frame, which the first one opens in.
            tauri_plugin_window_state::Builder::default()
                .with_denylist(&["engine"])
                .map_label(|label| if projects::is_project(label) { "project" } else { label })
                .build(),
        )
        .manage(projects::Projects::default())
        .manage(r_engine::REngine::default())
        .manage(updates::Found::default())
        .setup(|app| {
            projects::ask_before_quitting(app.handle());
            macos::show_menu_pictures();
            projects::restore_session(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            projects::take_opening,
            projects::set_document,
            projects::open_projects,
            projects::open_elsewhere,
            projects::set_typing,
            projects::set_min_width,
            projects::write_copy,
            projects::show_set_aside,
            projects::open_sample,
            projects::new_project,
            projects::choose_project,
            projects::cancel_quit,
            files::read_text,
            files::read_image,
            files::write_file,
            files::read_my_palettes,
            files::write_my_palettes,
            macos::set_recent_documents,
            macos::accent_color,
            macos::clipboard_text,
            macos::open_link,
            macos::set_spinner,
            pdf::pdf_of,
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
            RunEvent::Opened { urls } => {
                projects::open_files(app, urls.iter().filter_map(|url| url.to_file_path().ok()).collect())
            }
            RunEvent::WindowEvent { label, event: WindowEvent::Destroyed, .. } if projects::is_project(&label) => {
                projects::window_closed(app, &label)
            }
            // A click on the Dock icon while no window is open: a new project.
            RunEvent::Reopen { has_visible_windows: false, .. } => {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = projects::new_window(&app, None);
                });
            }
            _ => {}
        });
}
