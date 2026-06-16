//! LocalSend Desktop Application
//!
//! Cross-platform LAN file transfer application built with Tauri.
//! Uses the real LocalSendCore from localsend-core.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    local_send_lib::run();
}