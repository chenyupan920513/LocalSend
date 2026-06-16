import { app } from './App.js';
import './styles/main.css';
import { invoke } from '@tauri-apps/api/core';

console.log('[Bundle] main.js loaded');
console.log('[Bundle] Current URL:', window.location.href);
console.log('[Bundle] Base URL:', document.baseURI);

function mountApp() {
  console.log('[Bundle] Mounting app...');
  const container = document.getElementById('app');
  console.log('[Bundle] Container:', container);
  if (!container) {
    console.error('[Bundle] Container not found!');
    return;
  }
  app.mount(container);
  console.log('[Bundle] App mounted successfully');
}

// Wait for Tauri to be ready by checking if invoke is functional
async function waitForTauri(maxRetries = 50, interval = 100) {
  console.log('[Bundle] Waiting for Tauri to be ready...');

  for (let i = 0; i < maxRetries; i++) {
    try {
      // Try a simple invoke call to check if Tauri is ready
      await invoke('get_device_info');
      console.log('[Bundle] Tauri is ready after', i * interval, 'ms');
      return true;
    } catch (e) {
      // Check if it's a "not defined" error vs a command error
      if (e.message && e.message.includes('invoke')) {
        console.log('[Bundle] Invoke not ready, retry', i + 1, '/', maxRetries);
      } else {
        // Command error means Tauri is ready but command failed
        console.log('[Bundle] Tauri is ready (command error expected):', e.message);
        return true;
      }
    }
    await new Promise(r => setTimeout(r, interval));
  }
  console.error('[Bundle] Tauri not ready after', maxRetries * interval, 'ms');
  return false;
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', async () => {
  console.log('[Bundle] DOMContentLoaded fired');
  const isReady = await waitForTauri();
  if (isReady) {
    mountApp();
  } else {
    // Fallback: try anyway
    console.log('[Bundle] Attempting mount anyway...');
    mountApp();
  }
});