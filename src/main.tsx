import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import { editor } from './store/store';

// Dev-only handle for debugging and browser tests.
if (import.meta.env.DEV) (window as unknown as { __ics: unknown }).__ics = { editor };

// No StrictMode: it double-mounts the Pixi canvas in development.
createRoot(document.getElementById('root')!).render(<App />);
