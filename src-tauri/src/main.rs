#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if masterhub_x_app_lib::guard() || masterhub_x_app_lib::serve_claude() || masterhub_x_app_lib::forget_autostart() { return; }
    masterhub_x_app_lib::run();
}
