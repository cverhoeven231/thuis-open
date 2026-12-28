import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/tokens.css';
import './styles/app.css';
import './styles/widgets.css';
import './styles/ambience.css';
import './styles/weather.css';
import './styles/insights.css';
import './styles/agenda.css';
import './styles/scene.css';
import './styles/planner.css';
import './styles/setup.css';
import './styles/hallway.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
