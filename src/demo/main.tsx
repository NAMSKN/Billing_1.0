import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from '../renderer/App';
import { DemoBadge } from './DemoBadge';
import { installDemoApi } from './mockApi';
import '../renderer/index.css';

// window.api must exist before the first screen effect runs.
installDemoApi();

const badgeRoot = document.getElementById('demo-badge-root');
if (badgeRoot) ReactDOM.createRoot(badgeRoot).render(<DemoBadge />);

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
