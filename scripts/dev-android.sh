#!/bin/bash
set -e

# =============================================================================
# LocalSend Android development script (refreshed for the mobile/src-uniffi
# workspace layout, UniFFI proc-macro mode, and libcore_adapter.so).
#
# Default (no flags): build Rust + native libs + JS bundle, assemble APK,
# install on the connected device, launch the app.
#
# Flags:
#   --rust-only   Build the Rust core .so and copy it; skip the APK + install.
#   --no-build    Skip the Rust build (use the existing .so); assemble + install + launch.
#   --rebuild     Clean Rust target + Android build, then do a full build + install + launch.
#   --no-launch   Don't `am start` after installing.
#   --logcat      After launch, follow app logs (Ctrl+C to exit).
#   --arch=ARCH   Override target arch (default: arm64-v8a). One of:
#                 arm64-v8a, armeabi-v7a, x86_64, x86
#   --release     Build a release APK (default is debug).
#   --help        Show this help.
#
# Examples:
#   ./scripts/dev-android.sh
#   ./scripts/dev-android.sh --rust-only
#   ./scripts/dev-android.sh --rebuild --logcat
#   ./scripts/dev-android.sh --no-build
#   ./scripts/dev-android.sh --arch=arm64-v8a --release
# =============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
MOBILE_DIR="$PROJECT_ROOT/mobile"
ANDROID_DIR="$MOBILE_DIR/android"
JNI_DIR="$ANDROID_DIR/app/src/main/jniLibs"
UNIFFI_DIR="$MOBILE_DIR/src-uniffi"
APK_DIR="$ANDROID_DIR/app/build/outputs/apk"

# Defaults
ARCH="arm64-v8a"
BUILD_TYPE="debug"
DO_BUILD_RUST=1
DO_BUILD_APK=1
DO_INSTALL=1
DO_LAUNCH=1
DO_CLEAN=0
DO_LOGCAT=0
RUST_ONLY=0

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m'

log_info()    { echo -e "${CYAN}[INFO]${NC}    $1"; }
log_success() { echo -e "${GREEN}[SUCCESS]${NC} $1"; }
log_warn()    { echo -e "${YELLOW}[WARN]${NC}    $1"; }
log_error()   { echo -e "${RED}[ERROR]${NC}   $1"; }

usage() {
  sed -n '2,30p' "$0" | sed 's/^# \{0,1\}//'
}

# Parse flags
for arg in "$@"; do
  case "$arg" in
    --rust-only)    RUST_ONLY=1; DO_BUILD_APK=1; DO_INSTALL=1; DO_LAUNCH=1 ;;
    --no-build)     DO_BUILD_RUST=0 ;;
    --rebuild)      DO_CLEAN=1 ;;
    --no-launch)    DO_LAUNCH=0 ;;
    --logcat)       DO_LOGCAT=1 ;;
    --arch=*)       ARCH="${arg#*=}" ;;
    --release)      BUILD_TYPE="release" ;;
    --help|-h)      usage; exit 0 ;;
    *)              log_error "Unknown flag: $arg"; usage; exit 1 ;;
  esac
done

# Toolchain
export JAVA_HOME="${JAVA_HOME:-/Library/Java/JavaVirtualMachines/jdk-21.jdk/Contents/Home}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export PATH="$JAVA_HOME/bin:$PATH"

check_prerequisites() {
  if ! command -v cargo &>/dev/null; then
    log_error "cargo not found. Install Rust: https://rustup.rs"
    exit 1
  fi
  if ! cargo ndk --help &>/dev/null 2>&1; then
    log_error "cargo-ndk not found. Install: cargo install cargo-ndk"
    exit 1
  fi
  if [ ! -d "$ANDROID_HOME" ]; then
    log_error "ANDROID_HOME not found: $ANDROID_HOME"
    exit 1
  fi
}

check_device() {
  log_info "Checking connected devices..."
  if ! adb devices 2>/dev/null | grep -qE "device$"; then
    log_error "No device/emulator connected."
    log_info "Connect a device via USB, or start an emulator."
    exit 1
  fi
  adb devices | grep -E "device$" | head -3
  log_success "Device connected"
}

arch_to_target() {
  case "$1" in
    arm64-v8a)     echo "aarch64-linux-android" ;;
    armeabi-v7a)   echo "armv7-linux-androideabi" ;;
    x86_64)        echo "x86_64-linux-android" ;;
    x86)           echo "i686-linux-android" ;;
    *)             log_error "Unsupported arch: $1"; exit 1 ;;
  esac
}

arch_to_lib_path() {
  case "$1" in
    arm64-v8a)     echo "$UNIFFI_DIR/target/aarch64-linux-android/$BUILD_TYPE/libcore_adapter.so" ;;
    armeabi-v7a)   echo "$UNIFFI_DIR/target/armv7-linux-androideabi/$BUILD_TYPE/libcore_adapter.so" ;;
    x86_64)        echo "$UNIFFI_DIR/target/x86_64-linux-android/$BUILD_TYPE/libcore_adapter.so" ;;
    x86)           echo "$UNIFFI_DIR/target/i686-linux-android/$BUILD_TYPE/libcore_adapter.so" ;;
  esac
}

clean_rust() {
  log_info "Cleaning Rust target..."
  rm -rf "$UNIFFI_DIR/target"
}

clean_android() {
  log_info "Cleaning Android build..."
  (cd "$ANDROID_DIR" && ./gradlew clean) >/dev/null 2>&1 || true
  rm -rf "$APK_DIR"
}

build_rust() {
  local target mode
  target="$(arch_to_target "$ARCH")"
  if [ "$BUILD_TYPE" = "release" ]; then
    mode="--release"
  else
    mode=""
  fi
  log_info "Building Rust core ($target, $BUILD_TYPE)..."
  (cd "$UNIFFI_DIR" && cargo ndk -t "$ARCH" -P 21 build $mode)
  log_success "Rust core built"
}

copy_libs() {
  local src dest
  src="$(arch_to_lib_path "$ARCH")"
  dest="$JNI_DIR/$ARCH"
  if [ ! -f "$src" ]; then
    log_error "Expected $src but it's not there. Did the Rust build succeed?"
    exit 1
  fi
  mkdir -p "$dest"
  cp "$src" "$dest/libcore_adapter.so"
  log_success "Copied $ARCH/libcore_adapter.so"
}

build_apk() {
  local gradle_task
  if [ "$BUILD_TYPE" = "release" ]; then
    gradle_task="assembleRelease"
  else
    gradle_task="assembleDebug"
  fi
  log_info "Running ./gradlew $gradle_task (arch: $ARCH)..."
  (cd "$ANDROID_DIR" && ./gradlew "$gradle_task" -PreactNativeArchitectures="$ARCH")
  local apk
  if [ "$BUILD_TYPE" = "release" ]; then
    apk="$APK_DIR/release/app-release.apk"
  else
    apk="$APK_DIR/debug/app-debug.apk"
  fi
  if [ ! -f "$apk" ]; then
    log_error "APK not found at $apk"
    exit 1
  fi
  log_success "APK built: $apk"
  APK_PATH="$apk"
}

install_apk() {
  log_info "Installing $APK_PATH..."
  adb install -r "$APK_PATH"
  log_success "APK installed"
}

launch_app() {
  log_info "Launching com.localsend.app..."
  adb shell am start -n "com.localsend.app/.MainActivity" \
    -a android.intent.action.MAIN -c android.intent.category.LAUNCHER
  log_success "App launched"
}

show_logcat() {
  log_info "Tailing logcat (Ctrl+C to exit)..."
  adb logcat -v color "LocalSend:V" "LocalSendMobile:V" "LocalSendCore:V" "AndroidRuntime:E" "*:S" || \
    adb logcat -v color
}

# ----- main -----
check_prerequisites

if [ "$DO_CLEAN" = "1" ]; then
  clean_rust
  clean_android
fi

if [ "$DO_BUILD_RUST" = "1" ]; then
  build_rust
  copy_libs
fi

if [ "$RUST_ONLY" = "1" ]; then
  log_success "Rust build done. Skipping APK + install."
  exit 0
fi

build_apk
check_device
install_apk

if [ "$DO_LAUNCH" = "1" ]; then
  launch_app
fi

if [ "$DO_LOGCAT" = "1" ]; then
  show_logcat
fi

log_success "All done."
