#!/bin/bash
# Build script for LocalSend Android (UniFFI + Rust)
#
# This script builds the Rust core for Android targets and generates
# the UniFFI bindings for Kotlin (Android) and TypeScript.
#
# Prerequisites:
#   - Rust with Android targets: rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android
#   - Android NDK
#   - cargo-ndk: cargo install cargo-ndk
#   - uniffi-bindgen: cargo install uniffi-bindgen

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# The script lives at <repo>/scripts/build-android.sh. UniFFI sources and
# the Android project live under <repo>/mobile/. SCRIPT_DIR's parent is
# the repo root, and from there `mobile/` is the actual project root.
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")/mobile"

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo -e "${GREEN}=== LocalSend Android Build Script ===${NC}"
echo ""

# Check prerequisites
check_prerequisites() {
    echo -e "${YELLOW}Checking prerequisites...${NC}"

    if ! command -v cargo &> /dev/null; then
        echo -e "${RED}Error: Rust/Cargo not found${NC}"
        exit 1
    fi

    if ! cargo ndk --help &> /dev/null; then
        echo -e "${RED}Error: cargo-ndk not found. Install with: cargo install cargo-ndk${NC}"
        exit 1
    fi

    echo -e "${GREEN}Prerequisites OK${NC}"
    echo ""
}

# Build Rust for Android
build_rust() {
    echo -e "${YELLOW}Building Rust core for Android...${NC}"

    cd "$PROJECT_ROOT/src-uniffi"

    # Build for all Android architectures. The crate name in src-uniffi/Cargo.toml
    # is `core-adapter`, so the produced .so is `libcore_adapter.so` (NOT
    # `liblocalsend_mobile.so`).
    cargo ndk \
        -t arm64-v8a \
        -t armeabi-v7a \
        -t x86_64 \
        -P 21 \
        -o "$PROJECT_ROOT/src-uniffi/target/ndk-out" \
        build --release

    echo -e "${GREEN}Rust build completed${NC}"
    echo ""
}

# Copy libraries to Android project
copy_libs() {
    echo -e "${YELLOW}Copying libraries to Android project...${NC}"

    JNI_DIR="$PROJECT_ROOT/android/app/src/main/jniLibs"
    NDK_OUT="$PROJECT_ROOT/src-uniffi/target/ndk-out"

    if [ ! -d "$NDK_OUT" ]; then
        echo -e "${RED}Error: $NDK_OUT does not exist. Run build_rust first.${NC}"
        exit 1
    fi

    # Clean and copy each architecture's libs.
    for arch in arm64-v8a armeabi-v7a x86_64; do
        rm -rf "$JNI_DIR/$arch"
        mkdir -p "$JNI_DIR/$arch"
        cp "$NDK_OUT/$arch"/*.so "$JNI_DIR/$arch/"
    done

    echo -e "${GREEN}Libraries copied to $JNI_DIR:${NC}"
    for arch in arm64-v8a armeabi-v7a x86_64; do
        ls -la "$JNI_DIR/$arch" | sed "s/^/  [$arch] /"
    done
    echo ""
}

# Generate UniFFI Kotlin bindings
generate_kotlin_bindings() {
    echo -e "${YELLOW}Generating Kotlin bindings...${NC}"

    cd "$PROJECT_ROOT/src-uniffi"

    # Generate Kotlin bindings using uniffi-bindgen
    if command -v uniffi-bindgen &> /dev/null; then
        uniffi-bindgen generate \
            --library target/aarch64-linux-android/release/libcore_adapter.so \
            --language kotlin \
            --out-dir "$PROJECT_ROOT/android/app/src/main/java/"
        echo -e "${GREEN}Kotlin bindings generated${NC}"
    else
        echo -e "${YELLOW}uniffi-bindgen not found, skipping Kotlin bindings${NC}"
    fi

    echo ""
}

# Generate UniFFI TypeScript bindings
generate_ts_bindings() {
    echo -e "${YELLOW}Generating TypeScript bindings...${NC}"

    cd "$PROJECT_ROOT/src-uniffi"

    # Note: TypeScript bindings for UniFFI require a custom generator
    # or using uniffi-bindgen-react-native
    # For now, we use the manual TypeScript types in packages/localsend-mobile/

    echo -e "${YELLOW}TypeScript bindings: Using manual types from packages/localsend-mobile/${NC}"
    echo -e "${YELLOW}For auto-generated bindings, consider: npm install -g uniffi-bindgen-react-native${NC}"

    echo ""
}

# Main
main() {
    check_prerequisites
    build_rust
    copy_libs
    generate_kotlin_bindings
    generate_ts_bindings

    echo -e "${GREEN}=== Build completed successfully ===${NC}"
    echo ""
    echo "Next steps:"
    echo "  1. Open Android Studio and sync project"
    echo "  2. Build and run the Android app"
    echo ""
}

# Handle arguments
case "${1:-}" in
    --check)
        check_prerequisites
        ;;
    --rust-only)
        build_rust
        ;;
    --bindings-only)
        generate_kotlin_bindings
        generate_ts_bindings
        ;;
    --help|-h)
        echo "Usage: $0 [OPTION]"
        echo ""
        echo "Options:"
        echo "  --check          Check prerequisites only"
        echo "  --rust-only      Build Rust only, skip bindings"
        echo "  --bindings-only  Generate bindings only"
        echo "  --help, -h       Show this help"
        echo ""
        ;;
    *)
        main
        ;;
esac
