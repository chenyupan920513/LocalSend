/**
 * formatFileSize — format byte count to human-readable string.
 *
 * Used across file list / picker / transfer UI. Originally inlined in
 * a per-screen helper, but FileList / FilePicker / IncomingRequestList /
 * IncomingRequestModal all import from `@/types` (where it was never
 * exported). Centralizing here avoids drift.
 */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes === 0) return '0 B';
  const k = 1024;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), units.length - 1);
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${units[i]}`;
}
