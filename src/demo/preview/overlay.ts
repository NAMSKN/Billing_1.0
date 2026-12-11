const OVERLAY_ID = 'demo-preview-overlay';
const PRINT_HIDE_ID = 'demo-preview-print-style';

const BUTTON_STYLE =
  'padding:6px 14px;border:1px solid #6b7280;border-radius:6px;background:#fff;color:#111827;font:600 13px system-ui,sans-serif;cursor:pointer;';

/**
 * Shows a document in a full-screen overlay (an iframe with the HTML as srcdoc), with Print
 * and Close buttons; Esc closes it. Outside a browser (unit tests) it does nothing.
 */
export function showPreviewOverlay(html: string, title: string): void {
  if (typeof document === 'undefined') return;
  document.getElementById(OVERLAY_ID)?.remove();

  if (!document.getElementById(PRINT_HIDE_ID)) {
    const style = document.createElement('style');
    style.id = PRINT_HIDE_ID;
    style.textContent = `@media print { #${OVERLAY_ID} { display: none !important; } }`;
    document.head.appendChild(style);
  }

  const overlay = document.createElement('div');
  overlay.id = OVERLAY_ID;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', title);
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;background:rgba(17,24,39,0.82);';

  const toolbar = document.createElement('div');
  toolbar.style.cssText =
    'display:flex;align-items:center;gap:10px;padding:8px 14px;background:#111827;color:#f9fafb;font:600 13px system-ui,sans-serif;';
  const heading = document.createElement('span');
  heading.textContent = `${title} (demo)`;
  heading.style.cssText = 'flex:1;';

  const frame = document.createElement('iframe');
  frame.title = title;
  frame.srcdoc = html;
  frame.style.cssText = 'flex:1;width:100%;border:0;background:#e5e7eb;';

  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') close();
  };
  function close(): void {
    document.removeEventListener('keydown', onKey);
    overlay.remove();
  }

  const printButton = document.createElement('button');
  printButton.type = 'button';
  printButton.textContent = 'Print';
  printButton.style.cssText = BUTTON_STYLE;
  printButton.addEventListener('click', () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
  });

  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.textContent = 'Close';
  closeButton.setAttribute('aria-label', 'Close preview');
  closeButton.style.cssText = BUTTON_STYLE;
  closeButton.addEventListener('click', close);

  toolbar.append(heading, printButton, closeButton);
  overlay.append(toolbar, frame);
  document.body.appendChild(overlay);
  document.addEventListener('keydown', onKey);
  closeButton.focus();
}
