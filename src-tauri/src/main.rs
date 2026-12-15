// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Started by git or ssh to ask for a password: ask the Tributary that's running, and end.
    if let Some(code) = tributary_lib::git::askpass::helper() {
        std::process::exit(code);
    }
    tributary_lib::run()
}
