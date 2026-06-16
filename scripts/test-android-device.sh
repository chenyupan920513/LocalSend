#!/bin/bash
set -e

# =============================================================================
# LocalSend Android 真机测试脚本
#
# 功能：
#   1. 构建 Rust 核心 (Android NDK)
#   2. 复制 native libraries 到 jniLibs
#   3. 构建 APK
#   4. 安装到设备
#   5. 启动应用
#   6. 执行 API 测试
#   7. 查看日志
#
# 使用方法：
#   ./scripts/test-android-device.sh              # 完整流程
#   ./scripts/test-android-device.sh build        # 仅构建
#   ./scripts/test-android-device.sh rust         # 仅构建 Rust 核心
#   ./scripts/test-android-device.sh install      # 仅安装
#   ./scripts/test-android-device.sh api         # 仅运行 API 测试
#   ./scripts/test-android-device.sh logcat      # 查看日志
#   ./scripts/test-android-device.sh devices      # 列出设备
# =============================================================================

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
ANDROID_DIR="$PROJECT_DIR/android"
ANDROID_APP="$ANDROID_DIR/app"
PKG_NAME="com.localsend.app"
ACTIVITY="$PKG_NAME/.MainActivity"

# 颜色定义
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
CYAN='\033[0;36m'
BLUE='\033[0;34m'
NC='\033[0m'

log_info()    { echo -e "${CYAN}[INFO]${NC}    $1"; }
log_success() { echo -e "${GREEN}[OK]${NC}      $1"; }
log_error()   { echo -e "${RED}[ERROR]${NC}   $1"; }
log_warn()    { echo -e "${YELLOW}[WARN]${NC}   $1"; }
log_step()    { echo -e "${BLUE}[STEP]${NC}    $1"; }

# -----------------------------------------------------------------------------
# 检查环境
# -----------------------------------------------------------------------------
check_environment() {
    log_step "Checking environment..."

    if ! command -v adb &> /dev/null; then
        log_error "adb not found. Install Android SDK platform-tools."
        exit 1
    fi

    if ! command -v cargo &> /dev/null; then
        log_error "Rust/Cargo not found."
        exit 1
    fi

    # Check Android targets
    if ! rustup target list --installed 2>/dev/null | grep -q "aarch64-linux-android"; then
        log_warn "Android targets not installed. Adding..."
        rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android
    fi

    log_success "Environment OK"
}

# -----------------------------------------------------------------------------
# 检查设备连接
# -----------------------------------------------------------------------------
check_device() {
    log_info "Checking connected devices..."
    DEVICES=$(adb devices 2>/dev/null | grep -E "device$" | grep -v "List" || true)

    if [ -z "$DEVICES" ]; then
        log_error "No device/emulator connected"
        log_info "Start an emulator or connect a device via USB with debugging enabled"
        log_info "Tip: Enable USB debugging in Developer Options -> USB debugging"
        return 1
    fi

    echo "$DEVICES"
    log_success "Device connected"

    # Get device IP (for devices on WiFi)
    DEVICE_IP=$(adb shell "ip route show default" 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src") print $(i+1)}' | head -1 || echo "")
    if [ -n "$DEVICE_IP" ]; then
        log_info "Device IP: $DEVICE_IP"
    fi

    return 0
}

# -----------------------------------------------------------------------------
# 构建 Rust 核心 for Android
# -----------------------------------------------------------------------------
build_rust() {
    log_step "Building Rust core for Android..."

    cd "$PROJECT_DIR/src-uniffi"

    # Use cargo ndk directly
    if command -v cargo-ndk &> /dev/null; then
        log_info "Using cargo-ndk..."
        # Note: cargo-ndk on Apple Silicon only supports arm64-v8a and armeabi-v7a
        # x86/x86_64 targets require Rosetta/Intel Mac
        cargo ndk \
            -t arm64-v8a \
            -t armeabi-v7a \
            -P 21 \
            build --release
    else
        log_info "Using direct cargo with CC..."

        NDK_HOME="/Users/chenyupan/Library/Android/sdk/ndk/30.0.14904198"
        TOOLCHAIN="$NDK_HOME/toolchains/llvm/prebuilt/darwin-x86_64/bin"

        for target in aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android; do
            case $target in
                aarch64-linux-android)
                    CLANG="$TOOLCHAIN/aarch64-linux-android21-clang"
                    ;;
                armv7-linux-androideabi)
                    CLANG="$TOOLCHAIN/armv7-linux-androideabi21-clang"
                    ;;
                x86_64-linux-android)
                    CLANG="$TOOLCHAIN/x86_64-linux-android21-clang"
                    ;;
                i686-linux-android)
                    CLANG="$TOOLCHAIN/i686-linux-android21-clang"
                    ;;
            esac

            export CC="$CLANG"
            log_info "Building $target..."
            cargo build --target "$target" --release 2>&1 | tail -5
        done
    fi

    log_success "Rust core built"
}

# -----------------------------------------------------------------------------
# 复制 native libraries 到 jniLibs
# -----------------------------------------------------------------------------
copy_libs() {
    log_step "Copying native libraries to jniLibs..."

    JNI_DIR="$ANDROID_APP/src/main/jniLibs"
    rm -rf "$JNI_DIR"
    mkdir -p "$JNI_DIR"/{arm64-v8a,armeabi-v7a,x86_64,x86}

    # arm64-v8a
    LIB_PATH="$PROJECT_DIR/src-uniffi/target/aarch64-linux-android/release/liblocalsend_mobile.so"
    if [ -f "$LIB_PATH" ]; then
        cp "$LIB_PATH" "$JNI_DIR/arm64-v8a/"
        SIZE=$(ls -lh "$LIB_PATH" | awk '{print $5}')
        log_info "  Copied arm64-v8a: $SIZE"
    else
        log_warn "  Not found: arm64-v8a"
    fi

    # armeabi-v7a
    LIB_PATH="$PROJECT_DIR/src-uniffi/target/armv7-linux-androideabi/release/liblocalsend_mobile.so"
    if [ -f "$LIB_PATH" ]; then
        cp "$LIB_PATH" "$JNI_DIR/armeabi-v7a/"
        SIZE=$(ls -lh "$LIB_PATH" | awk '{print $5}')
        log_info "  Copied armeabi-v7a: $SIZE"
    else
        log_warn "  Not found: armeabi-v7a"
    fi

    # x86_64
    LIB_PATH="$PROJECT_DIR/src-uniffi/target/x86_64-linux-android/release/liblocalsend_mobile.so"
    if [ -f "$LIB_PATH" ]; then
        cp "$LIB_PATH" "$JNI_DIR/x86_64/"
        SIZE=$(ls -lh "$LIB_PATH" | awk '{print $5}')
        log_info "  Copied x86_64: $SIZE"
    else
        log_warn "  Not found: x86_64 (not supported on Apple Silicon)"
    fi

    # x86
    LIB_PATH="$PROJECT_DIR/src-uniffi/target/i686-linux-android/release/liblocalsend_mobile.so"
    if [ -f "$LIB_PATH" ]; then
        cp "$LIB_PATH" "$JNI_DIR/x86/"
        SIZE=$(ls -lh "$LIB_PATH" | awk '{print $5}')
        log_info "  Copied x86: $SIZE"
    else
        log_warn "  Not found: x86 (not supported on Apple Silicon)"
    fi

    log_success "Native libraries copied"
}

# -----------------------------------------------------------------------------
# 构建 APK
# -----------------------------------------------------------------------------
build_apk() {
    log_step "Building APK..."

    cd "$ANDROID_DIR"

    ./gradlew assembleDebug 2>&1 | tail -15

    if [ -f "$ANDROID_APP/build/outputs/apk/debug/app-debug.apk" ]; then
        SIZE=$(ls -lh "$ANDROID_APP/build/outputs/apk/debug/app-debug.apk" | awk '{print $5}')
        log_success "APK built: $SIZE"
    else
        log_error "APK build failed"
        return 1
    fi
}

# -----------------------------------------------------------------------------
# 安装 APK
# -----------------------------------------------------------------------------
install_apk() {
    check_device || return 1

    log_step "Installing APK..."
    APK_PATH="$ANDROID_APP/build/outputs/apk/debug/app-debug.apk"

    if [ ! -f "$APK_PATH" ]; then
        log_error "APK not found: $APK_PATH"
        log_info "Run '$0 build' first"
        return 1
    fi

    # Uninstall existing app first (to clean state)
    adb uninstall "$PKG_NAME" &>/dev/null || true

    # Install new APK
    adb install -r "$APK_PATH"

    if [ $? -eq 0 ]; then
        log_success "APK installed"
    else
        log_error "APK install failed"
        return 1
    fi
}

# -----------------------------------------------------------------------------
# 启动应用
# -----------------------------------------------------------------------------
launch_app() {
    check_device || return 1

    log_step "Launching LocalSend..."
    adb shell am start -n "$ACTIVITY" -a android.intent.action.MAIN -c android.intent.category.LAUNCHER

    # Wait for app to start
    sleep 2

    log_success "App launched"
}

# -----------------------------------------------------------------------------
# 运行 API 测试
# -----------------------------------------------------------------------------
run_api_tests() {
    check_device || return 1

    log_step "Running API tests..."

    # Get device IP
    DEVICE_IP=$(adb shell "ip route show default" 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src") print $(i+1)}' | head -1)
    PORT=53317
    BASE_URL="http://${DEVICE_IP}:${PORT}"

    echo ""
    echo "========================================"
    echo "API Test: $BASE_URL"
    echo "========================================"

    # Test 1: Ping
    echo ""
    log_info "Test 1: /api/ping"
    log_info "Note: App must call startDiscovery() before HTTP server is ready"
    PING_RESP=$(curl -s --connect-timeout 5 "${BASE_URL}/api/ping" 2>&1)
    if [ $? -eq 0 ]; then
        log_success "Ping OK"
        echo "  Response: $PING_RESP"
    else
        log_error "Ping FAILED - HTTP server may not be running"
        echo "  Make sure the app has called startDiscovery()"
        echo "  Error: $PING_RESP"
    fi

    # Test 2: CORS preflight
    echo ""
    log_info "Test 2: CORS preflight"
    CORS_CODE=$(curl -s -o /dev/null -w "%{http_code}" -X OPTIONS "${BASE_URL}/api/send" \
        -H "Origin: http://localhost:8081" \
        -H "Access-Control-Request-Method: POST" \
        -H "Access-Control-Request-Headers: Content-Type" 2>&1)
    if [ "$CORS_CODE" = "204" ]; then
        log_success "CORS preflight OK (204)"
    else
        log_warn "CORS preflight returned: $CORS_CODE"
    fi

    # Test 3: Get peers
    echo ""
    log_info "Test 3: /api/peers"
    PEERS_RESP=$(curl -s --connect-timeout 5 "${BASE_URL}/api/peers" 2>&1)
    if [ $? -eq 0 ]; then
        log_success "Peers endpoint OK"
        echo "  Response: $PEERS_RESP"
    else
        log_error "Peers endpoint FAILED"
    fi

    echo ""
    echo "========================================"
    log_success "API tests completed"
}

# -----------------------------------------------------------------------------
# 查看日志
# -----------------------------------------------------------------------------
show_logcat() {
    check_device || return 1

    log_step "Showing logcat (Ctrl+C to exit)..."
    echo ""
    adb logcat --format=color "*:$PKG_NAME:*" "*:W" | grep -v "^[0-9]*$" || true
}

# -----------------------------------------------------------------------------
# 完整流程
# -----------------------------------------------------------------------------
full_test() {
    check_environment
    check_device

    build_rust
    copy_libs
    build_apk
    install_apk
    launch_app

    echo ""
    log_success "========================================"
    log_success "  Build and install completed!"
    log_success "========================================"
    echo ""

    read -p "Run API tests now? [y/N]: " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        run_api_tests
    fi
}

# -----------------------------------------------------------------------------
# Main
# -----------------------------------------------------------------------------
case "${1:-full}" in
    full|all)
        full_test
        ;;
    build)
        build_rust
        copy_libs
        build_apk
        ;;
    rust)
        build_rust
        ;;
    install)
        install_apk
        ;;
    run|launch)
        install_apk
        launch_app
        ;;
    api|test)
        run_api_tests
        ;;
    logcat|log)
        show_logcat
        ;;
    devices)
        check_device
        ;;
    clean)
        log_info "Cleaning..."
        cd "$ANDROID_DIR"
        ./gradlew clean
        rm -rf "$ANDROID_APP/build/outputs/apk"
        log_success "Cleaned"
        ;;
    help|-h)
        echo "Usage: $0 [COMMAND]"
        echo ""
        echo "Commands:"
        echo "  full    - Complete build and test (default)"
        echo "  build   - Build Rust + copy libs + build APK"
        echo "  rust    - Build Rust core only"
        echo "  install - Install APK to device"
        echo "  run     - Install and launch app"
        echo "  api     - Run API tests"
        echo "  logcat  - View application logs"
        echo "  devices - List connected devices"
        echo "  clean   - Clean build artifacts"
        ;;
    *)
        log_error "Unknown command: $1"
        echo "Run '$0 help' for usage"
        exit 1
        ;;
esac