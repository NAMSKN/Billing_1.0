import type { CSSProperties } from 'react';

const PILL_STYLE: CSSProperties = {
  position: 'fixed',
  right: 12,
  bottom: 12,
  zIndex: 2147483000,
  pointerEvents: 'none',
  padding: '6px 12px',
  borderRadius: 999,
  background: '#92400e',
  color: '#ffffff',
  font: '600 12px/1.2 system-ui, -apple-system, "Segoe UI", sans-serif',
  boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
};

/** Fixed pill that tells the viewer this is a demo; it never intercepts clicks and is hidden in print. */
export function DemoBadge() {
  return (
    <div style={PILL_STYLE} role="note" aria-label="Demo notice" data-demo-badge="true">
      <style>{'@media print { [data-demo-badge] { display: none !important; } }'}</style>
      Demo - sample data, nothing is saved
    </div>
  );
}
