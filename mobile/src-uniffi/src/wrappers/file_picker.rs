// FilePicker adapter
// Trait definition is in lib.rs (for FfiConverterArc generation)

use std::path::{Path, PathBuf};
use std::sync::Arc;

use ::lscore as core_impl;
use crate::FilePicker;

pub struct FilePickerAdapter {
    pub inner: Arc<dyn FilePicker>,
}

#[async_trait::async_trait]
impl core_impl::FilePicker for FilePickerAdapter {
    async fn pick_files(
        &self,
        options: core_impl::FilePickerOptions,
    ) -> core_impl::Result<Vec<core_impl::SelectedFile>> {
        let ui_options = crate::wrappers::models::FilePickerOptionsInfo {
            multiple: options.multiple,
            filter_names: options.filters.iter().map(|f| f.name.clone()).collect(),
            filter_extensions: options
                .filters
                .iter()
                .flat_map(|f| f.extensions.clone())
                .collect(),
        };
        let ui_files = self
            .inner
            .pick_files(ui_options)
            .map_err(|e| core_impl::CoreError::Platform(format!("{:?}", e)))?;
        let core_files: Vec<core_impl::SelectedFile> = ui_files
            .into_iter()
            .enumerate()
            .map(|(i, f)| core_impl::SelectedFile {
                id: if f.id.is_empty() {
                    format!("file-{}", i)
                } else {
                    f.id
                },
                path: PathBuf::from(f.path),
                name: f.name,
                size: f.size,
                mime_type: f.mime_type,
            })
            .collect();
        Ok(core_files)
    }

    async fn save_file(
        &self,
        file: &core_impl::TransferFile,
        dest: &Path,
    ) -> core_impl::Result<PathBuf> {
        let _ = self
            .inner
            .save_file(
                file.path.clone().unwrap_or_default(),
                dest.to_string_lossy().to_string(),
            )
            .map_err(|e| core_impl::CoreError::Platform(format!("{:?}", e)))?;
        Ok(dest.to_path_buf())
    }

    async fn read_file_chunk(
        &self,
        file_id: &str,
        offset: u64,
        length: u64,
    ) -> core_impl::Result<Vec<u8>> {
        self.inner
            .read_file_chunk(file_id.to_string(), offset, length)
            .map_err(|e| core_impl::CoreError::Platform(format!("{:?}", e)))
    }

    async fn save_received_file(
        &self,
        src_path: &Path,
        name: &str,
        mime_type: &str,
    ) -> core_impl::Result<String> {
        let final_path = self
            .inner
            .save_received_file(
                src_path.to_string_lossy().to_string(),
                name.to_string(),
                mime_type.to_string(),
            )
            .map_err(|e| core_impl::CoreError::Platform(format!("{:?}", e)))?;
        Ok(final_path)
    }
}
