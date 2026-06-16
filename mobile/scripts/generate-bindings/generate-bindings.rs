// UniFFI Binding Generator (proc-macro / library mode)
//
// Generates Kotlin + Swift bindings for the `core-adapter` cdylib produced by
// `mobile/src-uniffi`. Reads the proc-macro metadata embedded in the compiled
// library — no UDL file is required.
//
// Run:  cargo run --manifest-path mobile/scripts/generate-bindings/Cargo.toml

use anyhow::{Context, Result};
use camino::Utf8PathBuf;
use uniffi_bindgen::bindings::{generate as generate_bindings, GenerateOptions, TargetLanguage};

fn main() -> Result<()> {
    let paths = resolve_paths()?;

    let library_path = find_uniffi_library(&paths.uniffi_dir).context(
        "Compiled libcore_adapter.{so,dylib,dll} not found. \
         Run `cargo build` (or `cargo build --release`) in mobile/src-uniffi/ first.",
    )?;
    println!("Using library: {library_path}");

    // The proc-macro namespace is derived from the *lib* name (`core_adapter`),
    // not the Cargo package name (`core-adapter`). The dylib embeds symbols
    // like `UNIFFI_META_CORE_ADAPTER_*`, so `crate_filter` must use the
    // underscored form. The generated Kotlin file lands at
    // `uniffi/core_adapter/core_adapter.kt` with `package uniffi.core_adapter`.
    let crate_filter = Some("core_adapter".to_string());

    let options = GenerateOptions {
        languages: vec![TargetLanguage::Kotlin, TargetLanguage::Swift],
        source: library_path,
        out_dir: paths.out_dir.clone(),
        config_override: None,
        format: true,
        crate_filter,
        metadata_no_deps: true,
    };

    generate_bindings(options).context("Generating bindings")?;
    println!("Bindings generated in {}", paths.out_dir);
    Ok(())
}

struct Paths {
    uniffi_dir: Utf8PathBuf,
    out_dir: Utf8PathBuf,
}

fn resolve_paths() -> Result<Paths> {
    let manifest_dir = std::env::var("CARGO_MANIFEST_DIR")
        .context("CARGO_MANIFEST_DIR not set (run via `cargo run`)?")?;
    let tools_dir = Utf8PathBuf::from(manifest_dir);
    // mobile/scripts/generate-bindings/ → mobile/scripts/ → mobile/
    let mobile_dir = tools_dir
        .parent()
        .and_then(|p| p.parent())
        .context("Expected tools dir to be at mobile/scripts/generate-bindings/")?;

    let uniffi_dir = mobile_dir.join("src-uniffi");
    let out_dir = mobile_dir.join("generated/mobile-bindings");
    std::fs::create_dir_all(&out_dir).context("Failed to create output directory")?;

    Ok(Paths {
        uniffi_dir,
        out_dir,
    })
}

fn find_uniffi_library(uniffi_dir: &camino::Utf8Path) -> Option<Utf8PathBuf> {
    for build_type in &["release", "debug"] {
        let target_dir = uniffi_dir.join(format!("target/{build_type}"));
        for name in &["libcore_adapter.dylib", "libcore_adapter.so", "libcore_adapter.dll"] {
            let p = target_dir.join(name);
            if p.exists() {
                return Some(p);
            }
        }
    }
    None
}
