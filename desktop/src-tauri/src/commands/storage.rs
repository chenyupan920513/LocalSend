//! Storage commands
//!
//! Tauri IPC commands for file storage functionality

use crate::models::{ReceivedFile, TransferFile};
use std::sync::Arc;
use tauri::State;
use tokio::sync::RwLock;

use localsend_core::LocalSendCore;

/// Get all received files
#[tauri::command]
pub async fn get_received_files(
    state: State<'_, Arc<RwLock<LocalSendCore>>>,
) -> Result<Vec<ReceivedFile>, String> {
    let core = state.read().await;
    let files = core.storage().list_received_files().await;

    // Convert core ReceivedFile to tauri ReceivedFile
    let files: Vec<ReceivedFile> = files
        .into_iter()
        .map(|f| ReceivedFile {
            id: f.id,
            name: f.name,
            size: f.size,
            path: f.path,
            received_at: f.received_at,
            from_peer: f.from_peer,
        })
        .collect();

    Ok(files)
}

/// Clear received files history
#[tauri::command]
pub async fn clear_received_files(
    state: State<'_, Arc<RwLock<LocalSendCore>>>,
) -> Result<(), String> {
    let core = state.read().await;
    core.storage()
        .clear_received_files()
        .await
        .map_err(|e| e.to_string())
}

/// Open file picker dialog
#[tauri::command]
pub async fn pick_files(
    state: State<'_, Arc<RwLock<LocalSendCore>>>,
    multiple: bool,
) -> Result<Vec<TransferFile>, String> {
    tracing::info!("[STORAGE] pick_files called: multiple={}", multiple);

    // 1. Get Core
    let core = state.read().await;

    // 2. Construct Core type options (no filters for now)
    let options = localsend_core::capabilities::FilePickerOptions {
        multiple,
        filters: vec![],
    };

    // 3. Call Core (through trait)
    let selected = core.pick_files(options)
        .await
        .map_err(|e| e.to_string())?;

    // 4. Convert to Tauri types (SelectedFile -> TransferFile)
    let files: Vec<TransferFile> = selected
        .into_iter()
        .map(|f| TransferFile {
            id: f.id,
            name: f.name,
            size: f.size,
            mime_type: f.mime_type.unwrap_or_default(),
            path: Some(f.path.to_string_lossy().to_string()),
            data: None,
        })
        .collect();

    tracing::info!("[STORAGE] pick_files returning {} files", files.len());
    Ok(files)
}

/// Save a file to a specific location
#[tauri::command]
pub async fn save_file(
    _file: TransferFile,
    default_path: Option<String>,
    app: tauri::AppHandle,
) -> Result<String, String> {
    use tauri_plugin_dialog::DialogExt;

    let mut builder = app.dialog().file();

    if let Some(path) = default_path {
        builder = builder.set_file_name(&path);
    }

    match builder.blocking_save_file() {
        Some(save_path) => {
            // Convert FilePath to string
            let path_str = save_path
                .as_path()
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_else(|| save_path.to_string());
            Ok(path_str)
        }
        _ => Err("No save path selected".to_string()),
    }
}
