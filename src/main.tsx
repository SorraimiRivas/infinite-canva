import { createRoot } from 'react-dom/client';
import { App } from './App';
import '@fontsource-variable/inter';
import '@fontsource/spectral-sc/500.css';
import '@fontsource/jetbrains-mono/500.css';
import './styles.css';
import './ui/kit.css';
import { initTheme } from './theme/theme';
import { actions, editor } from './store/store';

// Dev-only handle for debugging and browser tests.
if (import.meta.env.DEV) (window as unknown as { __ics: unknown }).__ics = { editor, actions };

initTheme();

// No StrictMode: it double-mounts the Pixi canvas in development.
createRoot(document.getElementById('root')!).render(<App />);
