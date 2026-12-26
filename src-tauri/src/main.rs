#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if masterhub_x_app_lib::serve_claude() { return; }
    masterhub_x_app_lib::run();
}
