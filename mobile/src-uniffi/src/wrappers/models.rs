// UniFFI Record wrappers for core data models

use std::path::PathBuf;
use std::time::Duration;
use ::lscore as core_impl;

#[derive(uniffi::Record, Clone, Debug)]
pub struct CoreConfigInfo {
    pub discovery_port: u16,
    pub broadcast_interval_ms: u64,
    pub peer_timeout_ms: u64,
    pub http_port: u16,
    pub chunk_size: u64,
    pub max_concurrent_transfers: u64,
    pub transfer_timeout_ms: u64,
    pub received_dir_name: String,
    pub max_history_count: u64,
    pub require_pairing: bool,
    pub verify_checksum: bool,
}

impl From<CoreConfigInfo> for core_impl::CoreConfig {
    fn from(c: CoreConfigInfo) -> Self {
        Self {
            discovery_port: c.discovery_port,
            broadcast_interval: Duration::from_millis(c.broadcast_interval_ms),
            peer_timeout: Duration::from_millis(c.peer_timeout_ms),
            http_port: c.http_port,
            chunk_size: c.chunk_size,
            max_concurrent_transfers: c.max_concurrent_transfers as usize,
            transfer_timeout: Duration::from_millis(c.transfer_timeout_ms),
            received_dir_name: c.received_dir_name,
            max_history_count: c.max_history_count as usize,
            require_pairing: c.require_pairing,
            verify_checksum: c.verify_checksum,
        }
    }
}

impl From<core_impl::CoreConfig> for CoreConfigInfo {
    fn from(c: core_impl::CoreConfig) -> Self {
        Self {
            discovery_port: c.discovery_port,
            broadcast_interval_ms: c.broadcast_interval.as_millis() as u64,
            peer_timeout_ms: c.peer_timeout.as_millis() as u64,
            http_port: c.http_port,
            chunk_size: c.chunk_size,
            max_concurrent_transfers: c.max_concurrent_transfers as u64,
            transfer_timeout_ms: c.transfer_timeout.as_millis() as u64,
            received_dir_name: c.received_dir_name,
            max_history_count: c.max_history_count as u64,
            require_pairing: c.require_pairing,
            verify_checksum: c.verify_checksum,
        }
    }
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct LocalDeviceInfo {
    pub id: String,
    pub name: String,
    pub platform: String,
    pub host: String,
    pub port: u16,
}

impl From<core_impl::LocalDevice> for LocalDeviceInfo {
    fn from(d: core_impl::LocalDevice) -> Self {
        Self {
            id: d.id,
            name: d.name,
            platform: platform_to_string(d.platform),
            host: d.host,
            port: d.port,
        }
    }
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct PeerDeviceInfo {
    pub id: String,
    pub name: String,
    pub platform: String,
    pub host: String,
    pub port: u16,
    pub last_seen: i64,
}

impl From<core_impl::PeerDevice> for PeerDeviceInfo {
    fn from(p: core_impl::PeerDevice) -> Self {
        Self {
            id: p.id,
            name: p.name,
            platform: platform_to_string(p.platform),
            host: p.host,
            port: p.port,
            last_seen: p.last_seen,
        }
    }
}

impl From<PeerDeviceInfo> for core_impl::PeerDevice {
    fn from(p: PeerDeviceInfo) -> Self {
        Self {
            id: p.id,
            name: p.name,
            platform: platform_from_string(&p.platform),
            host: p.host,
            port: p.port,
            last_seen: p.last_seen,
        }
    }
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct TransferFileInfo {
    pub id: String,
    pub name: String,
    pub size: u64,
    pub mime_type: String,
    pub path: Option<String>,
    pub data: Option<String>,
    pub checksum: Option<String>,
}

impl From<core_impl::TransferFile> for TransferFileInfo {
    fn from(f: core_impl::TransferFile) -> Self {
        Self {
            id: f.id,
            name: f.name,
            size: f.size,
            mime_type: f.mime_type,
            path: f.path,
            data: f.data,
            checksum: f.checksum,
        }
    }
}

impl From<TransferFileInfo> for core_impl::TransferFile {
    fn from(f: TransferFileInfo) -> Self {
        Self {
            id: f.id,
            name: f.name,
            size: f.size,
            mime_type: f.mime_type,
            path: f.path,
            data: f.data,
            checksum: f.checksum,
        }
    }
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct TransferSessionInfo {
    pub id: String,
    pub files: Vec<TransferFileInfo>,
    pub total_size: u64,
    pub transferred_size: u64,
    pub status: String,
    pub state: String,
    pub direction: String,
    pub peer: PeerDeviceInfo,
    pub created_at: i64,
    pub updated_at: i64,
    pub error: Option<String>,
}

impl From<core_impl::TransferSession> for TransferSessionInfo {
    fn from(s: core_impl::TransferSession) -> Self {
        Self {
            id: s.id,
            files: s.files.into_iter().map(Into::into).collect(),
            total_size: s.total_size,
            transferred_size: s.transferred_size,
            status: format!("{:?}", s.status),
            state: format!("{:?}", s.state),
            direction: format!("{:?}", s.direction),
            peer: s.peer.into(),
            created_at: s.created_at,
            updated_at: s.updated_at,
            error: s.error,
        }
    }
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct SelectedFileInfo {
    pub id: String,
    pub path: String,
    pub name: String,
    pub size: u64,
    pub mime_type: Option<String>,
}

impl From<core_impl::SelectedFile> for SelectedFileInfo {
    fn from(f: core_impl::SelectedFile) -> Self {
        Self {
            id: f.id,
            path: f.path.to_string_lossy().to_string(),
            name: f.name,
            size: f.size,
            mime_type: f.mime_type,
        }
    }
}

#[derive(uniffi::Record, Clone, Debug)]
pub struct FilePickerOptionsInfo {
    pub multiple: bool,
    pub filter_names: Vec<String>,
    pub filter_extensions: Vec<String>,
}

impl From<FilePickerOptionsInfo> for core_impl::FilePickerOptions {
    fn from(o: FilePickerOptionsInfo) -> Self {
        Self {
            multiple: o.multiple,
            filters: o
                .filter_names
                .iter()
                .zip(o.filter_extensions.iter())
                .map(|(name, ext)| core_impl::FileFilter {
                    name: name.clone(),
                    extensions: vec![ext.clone()],
                })
                .collect(),
        }
    }
}

// ==================== Platform conversions ====================

fn platform_to_string(p: core_impl::Platform) -> String {
    match p {
        core_impl::Platform::Android => "android".to_string(),
        core_impl::Platform::Ios => "ios".to_string(),
        core_impl::Platform::Macos => "macos".to_string(),
        core_impl::Platform::Windows => "windows".to_string(),
        core_impl::Platform::Linux => "linux".to_string(),
        core_impl::Platform::Web => "web".to_string(),
    }
}

fn platform_from_string(s: &str) -> core_impl::Platform {
    match s.to_lowercase().as_str() {
        "android" => core_impl::Platform::Android,
        "ios" => core_impl::Platform::Ios,
        "macos" => core_impl::Platform::Macos,
        "windows" => core_impl::Platform::Windows,
        "linux" => core_impl::Platform::Linux,
        "web" => core_impl::Platform::Web,
        _ => core_impl::Platform::Android,
    }
}

pub fn path_to_string(p: &PathBuf) -> String {
    p.to_string_lossy().to_string()
}

pub fn string_to_path(s: &str) -> PathBuf {
    PathBuf::from(s)
}
