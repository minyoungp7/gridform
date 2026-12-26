import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { hosted } from './project';
const Workspace =
  !hosted && location.pathname === '/pilot'
    ? React.lazy(() => import('./Pilot'))
    : !hosted && location.pathname === '/intake'
      ? React.lazy(() => import('./Intake'))
      : App;
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <React.Suspense fallback={null}>
      <Workspace />
    </React.Suspense>
  </React.StrictMode>
);
