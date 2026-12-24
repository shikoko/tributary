//! Tributary: a git history graph viewer. The Rust side reads repositories with gix and
//! changes them with the user's own git; the frontend calls it through [`commands`].

// A window app has no console to print to: what it says goes in the window or the activity
// log. A print left in from debugging fails the checks (they deny clippy's warnings).
#![warn(clippy::print_stdout, clippy::print_stderr, clippy::dbg_macro)]

pub mod accounts;
pub mod actions;
pub mod ai;
mod app_icon;
pub mod apps;
pub mod avatars;
#[cfg(test)]
mod bindings;
pub mod bitbucket;
pub mod ci;
pub mod ci_log;
pub mod codeowners;
pub mod commands;
mod conditional;
pub mod custom_commands;
mod data_folder;
pub mod diagnostics;
pub mod error;
pub mod forgejo;
pub mod forks;
pub mod git;
pub mod github;
pub mod gitlab;
pub mod graph;
pub mod host;
pub mod issues;
pub mod links;
pub mod locks;
pub mod open_folder;
pub mod problems;
pub mod repo;
pub mod repo_account;
pub mod requests;
pub mod reviews;
pub mod said;
pub mod settings_repo;
pub mod since;
mod site;
mod spelling;
pub mod textures;
pub mod theme_files;
pub mod unreal;
pub mod updates;
pub mod watch;
mod web_content;
mod window_place;

use tauri::Emitter;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // A panic is noted in the problems log (once the app knows its log folder).
    problems::note_panics();
    let mut context = tauri::generate_context!();
    let data_folder = data_folder::use_if_there(context.config_mut());
    // The PATH for git and what it runs is worked out while the window opens: on a Mac it
    // asks the login shell, which can take a moment (see `host`).
    std::thread::spawn(|| {
        let _ = host::search_path();
    });
    // A folder it was started with (Explorer's Open in Tributary), for the window to open.
    open_folder::note_start();
    // One Tributary at a time: started again while running (with a folder from Explorer, say),
    // the new copy hands its folders to the running one and quits. It's the first plugin, so
    // the new copy does nothing else first.
    let builder =
        tauri::Builder::default().plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            open_folder::another_start(app, args, &cwd);
        }));
    // The window is loaded again when its web content process stops, which empties it. On Linux
    // and Windows, `web_content::watch` listens for it, once there's a window.
    #[cfg(target_os = "macos")]
    let builder = builder.on_web_content_process_terminate(|webview| {
        web_content::stopped(None, || webview.reload());
    });
    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(window_place::plugin())
        .manage(updates::Pending::default())
        .manage(watch::Watching::default())
        .setup(move |app| {
            // The window goes back where it was (its display, place and size), and shows.
            window_place::restore(app.handle());
            let handle = app.handle().clone();
            git::on_activity(move |entry| {
                let _ = handle.emit("activity", entry);
            });
            // A password git needs for something someone asked for: the window asks for it.
            let handle = app.handle().clone();
            git::askpass::on_prompt(move |event| match event {
                git::askpass::PromptEvent::Ask(prompt) => {
                    let _ = handle.emit("git-prompt", prompt);
                    // Pushing, they may have gone to another window meanwhile.
                    if let Some(window) = tauri::Manager::get_webview_window(&handle, "main")
                        && !window.is_focused().unwrap_or(true)
                    {
                        let _ = window
                            .request_user_attention(Some(tauri::UserAttentionType::Informational));
                    }
                }
                git::askpass::PromptEvent::Closed(id) => {
                    let _ = handle.emit("git-prompt-closed", id);
                }
            });
            app_icon::restore(app.handle());
            spelling::turn_on(app.handle());
            #[cfg(not(target_os = "macos"))]
            web_content::watch(app.handle());
            // The version it was built as (a release's, not Cargo.toml's), for the log and
            // Diagnostics.
            diagnostics::set_app_version(app.package_info().version.to_string());
            // What goes wrong in the window is kept in a small log in the app's log folder.
            if let Ok(folder) = tauri::Manager::path(app).app_log_dir() {
                problems::keep_in(folder);
                if let Err(problem) = &data_folder {
                    problems::note(problem);
                }
                // Crash reports from before this start (the window going blank last time).
                std::thread::spawn(problems::save_crash_reports);
            }
            // Authors' pictures are kept between sessions, to show at once.
            if let Ok(folder) = tauri::Manager::path(app).app_cache_dir() {
                avatars::keep_in(folder.join("avatars"));
            }
            Ok(())
        })
        .invoke_handler(commands::handler())
        .build(context);
    match app {
        Ok(app) => app.run(|app, event| {
            // A downloaded update that wasn't restarted for is installed as Tributary quits.
            if let tauri::RunEvent::Exit = event {
                updates::install_on_quit(app);
            }
            // A Mac doesn't start the app with the file that was double-clicked: it tells it,
            // as it starts or while it's running.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = &event {
                let files = urls.iter().filter_map(|url| url.to_file_path().ok());
                theme_files::ask_now(app, files.collect());
                open_folder::come_forward(app);
            }
        }),
        // Nothing to show a window with: say why on the console, as the process ends.
        #[allow(clippy::print_stderr)]
        Err(error) => eprintln!("Tributary couldn't start: {error}"),
    }
}
