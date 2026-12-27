import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App.js';
import { AuthProvider } from './context/AuthContext.js';
import { DeviceProvider } from './context/DeviceContext.js';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AuthProvider>
      <DeviceProvider>
        <App />
      </DeviceProvider>
    </AuthProvider>
  </React.StrictMode>
);
