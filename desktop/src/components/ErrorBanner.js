/**
 * ErrorBanner component - displays error messages
 */
export function ErrorBanner({ error, onDismiss }) {
  if (!error) return '';

  return `
    <div class="error-banner">
      <span>${error}</span>
      <button class="error-banner-close" data-action="dismiss-error">&times;</button>
    </div>
  `;
}