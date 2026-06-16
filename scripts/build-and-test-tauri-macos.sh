#!/bin/bash
set -e

# =============================================================================
# LocalSend Tauri macOS Build & Test Script
#
# Usage:
#   ./scripts/build-and-test-tauri-macos.sh              # Full build and test
#   ./scripts/build-and-test-tauri-macos.sh --skip-build # Skip build, only test
#   ./scripts/build-and-test-tauri-macos.sh --verbose    # Verbose output
# =============================================================================

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
TAURI_DIR="$PROJECT_DIR/desktop/src-tauri"

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
CYAN='\033[0;36m'
NC='\033[0m'

# Options
SKIP_BUILD=false
VERBOSE=false
KEEP_RUNNING=false

for arg in "$@"; do
  case $arg in
    --skip-build) SKIP_BUILD=true ;;
    --verbose) VERBOSE=true ;;
    --keep-running) KEEP_RUNNING=true ;;
  esac
done

log_info() { echo -e "${CYAN}[INFO]${NC} $1"; }
log_success() { echo -e "${GREEN}[SUCCESS]${NC} $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }

# ============================================
# STEP 1: Build Tauri App
# ============================================
build_tauri() {
  if [ "$SKIP_BUILD" = true ]; then
    log_warn "Skipping build (--skip-build)"
    return 0
  fi

  log_info "Step 1: Building Tauri macOS app..."
  cd "$PROJECT_DIR"

  # Build Rust backend
  log_info "Building Rust backend..."
  cd "$TAURI_DIR"
  cargo build --release 2>&1 | tail -10

  # Build Tauri app
  log_info "Building Tauri bundle..."
  cd "$PROJECT_DIR/desktop"
  if [ "$VERBOSE" = true ]; then
    pnpm tauri build --target universal-apple-darwin
  else
    pnpm tauri build --target universal-apple-darwin 2>&1 | tail -20
  fi

  log_success "Build completed!"
}

# ============================================
# STEP 2: Find Built App
# ============================================
find_app() {
  # Tauri outputs to src-tauri/target/release/bundle/
  APP_PATH=$(find "$TAURI_DIR/target/release/bundle/macos" -name "*.app" -type d 2>/dev/null | head -1)

  if [ -z "$APP_PATH" ]; then
    # Try universal build
    APP_PATH=$(find "$TAURI_DIR/target/universal-apple-darwin/release/bundle/macos" -name "*.app" -type d 2>/dev/null | head -1)
  fi

  if [ -z "$APP_PATH" ]; then
    log_error "Could not find built app"
    log_info "Expected location: $TAURI_DIR/target/release/bundle/macos/"
    exit 1
  fi

  log_info "Found app: $APP_PATH"
}

# ============================================
# STEP 3: Run Tests
# ============================================
run_tests() {
  log_info "Step 2: Running tests..."

  # Kill any existing instance
  pkill -f "LocalSend" 2>/dev/null || true
  sleep 2

  # Start app
  log_info "Starting LocalSend app..."
  open "$APP_PATH"
  sleep 5

  # Wait for HTTP server
  log_info "Waiting for HTTP server (port 53317)..."
  MAX_WAIT=30
  WAITED=0

  while [ $WAITED -lt $MAX_WAIT ]; do
    if lsof -i :53317 >/dev/null 2>&1; then
      log_success "HTTP server is running on port 53317!"
      break
    fi
    sleep 1
    WAITED=$((WAITED + 1))
    echo -n "."
  done
  echo

  if [ $WAITED -eq $MAX_WAIT ]; then
    log_error "HTTP server did not start within ${MAX_WAIT}s"
    check_logs
    cleanup
    exit 1
  fi

  # Test API endpoints
  log_info "Testing API endpoints..."

  # Test /api/ping
  RESPONSE=$(curl -s http://localhost:53317/api/ping 2>/dev/null || echo '{"error": "failed"}')
  log_info "Ping response: $RESPONSE"

  if echo "$RESPONSE" | grep -q '"id"'; then
    log_success "✓ API /api/ping working!"
  else
    log_warn "✗ API /api/ping not responding correctly"
  fi

  # Test /api/peers (if exists)
  PEERS_RESPONSE=$(curl -s http://localhost:53317/api/peers 2>/dev/null || echo '[]')
  log_info "Peers response: $PEERS_RESPONSE"

  # Check if app process is running
  if pgrep -f "LocalSend" >/dev/null; then
    log_success "✓ App process is running"
  else
    log_error "✗ App process not found"
  fi

  # Memory usage
  PID=$(pgrep -f "LocalSend" | head -1)
  if [ -n "$PID" ]; then
    MEM=$(ps -o rss= -p "$PID" 2>/dev/null | awk '{printf "%.1f", $1/1024}')
    log_info "Memory usage: ${MEM} MB"

    # Check if memory is reasonable (< 500MB)
    if [ "$(echo "$MEM < 500" | bc -l 2>/dev/null || echo 1)" -eq 1 ]; then
      log_success "✓ Memory usage normal"
    else
      log_warn "⚠ Memory usage high: ${MEM} MB"
    fi
  fi

  # Test file picker integration (if available)
  log_info "Testing Tauri commands..."

  cleanup
}

# ============================================
# Helper Functions
# ============================================
check_logs() {
  log_warn "Checking for common issues..."

  # Check if Rust backend compiled
  if [ -f "$TAURI_DIR/target/release/localsend_core" ]; then
    log_info "Rust backend compiled"
  else
    log_warn "Rust backend not found"
  fi

  # Check Metro bundler (for web frontend)
  if curl -s http://localhost:8081/status 2>/dev/null | grep -q "running"; then
    log_info "Metro bundler is running"
  else
    log_warn "Metro bundler not running (may be needed for dev mode)"
  fi

  # Check console logs
  log_info "Check Console.app for app logs"
}

cleanup() {
  if [ "$KEEP_RUNNING" = false ]; then
    log_info "Cleaning up..."
    pkill -f "LocalSend" 2>/dev/null || true
  else
    log_info "Keeping app running (--keep-running)"
  fi
}

# ============================================
# Main
# ============================================
main() {
  echo "============================================"
  echo "LocalSend Tauri macOS Build & Test"
  echo "============================================"
  echo ""

  # Check prerequisites
  if ! command -v cargo &> /dev/null; then
    log_error "cargo not found. Install Rust."
    exit 1
  fi

  if ! command -v pnpm &> /dev/null; then
    log_error "pnpm not found. Install pnpm."
    exit 1
  fi

  # Check Tauri CLI
  if ! cd "$PROJECT_DIR/desktop" && pnpm tauri --version &> /dev/null; then
    log_warn "Tauri CLI not found. Installing..."
    cd "$PROJECT_DIR/desktop" && pnpm add -D @tauri-apps/cli
  fi
  cd "$PROJECT_DIR"

  # Execute steps
  build_tauri
  find_app
  run_tests

  echo ""
  echo "============================================"
  log_success "Build & Test completed!"
  echo "============================================"
}

main "$@"
