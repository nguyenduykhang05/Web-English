import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import './i18n';
import './globals.css';
import './school.css';
import './components/continuity/continuity.css';
import './workspace.css';
import './components/ui/desk.css';
import './components/ui/motion.css';
import './components/ui/professional.css';
import './experience.css';
import './layout/appSidebar.css';
import './styles/design-system.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
