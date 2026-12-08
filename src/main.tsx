import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

// No StrictMode: it double-mounts the Pixi canvas in development.
createRoot(document.getElementById('root')!).render(<App />);
