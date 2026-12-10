/**
 * The app is built on the UI kit (src/ui/kit.tsx): screens compose kit
 * components and never style their own buttons, fields or menus. This guards
 * that rule where it tends to erode: a raw control or a one-off control style
 * added outside the kit.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '../../src');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');

/**
 * Raw form elements allowed outside the kit, each for a reason no kit
 * component covers. Adding to this list should be rare: use the kit first.
 */
const ALLOWED: Record<string, string[]> = {
  'ui/Toolbar.tsx': ['<input'], // hidden file picker
  'ui/CanvasOverlays.tsx': ['<input'], // hidden file picker
  'ui/TopBar.tsx': ['<input'], // the board name, a title that edits in place
  'ui/CommandMenu.tsx': ['<input'], // the command menu's large search line
  'ui/LibraryPanel.tsx': ['<input', '<button', '<button'], // hidden file picker; the two overlay actions on an asset tile
  'ui/MapPanel.tsx': ['<button', '<button', '<button'], // map card header, area colour chip, area name (map typeface)
  'canvas/TextEditor.tsx': ['<textarea', '<input'], // in-place editors drawn over the canvas item
};

describe('UI kit', () => {
  it('is the only place that renders raw buttons, fields and selects', () => {
    const files = [
      ...readdirSync(join(SRC, 'ui')).filter((f) => f.endsWith('.tsx') && f !== 'kit.tsx').map((f) => `ui/${f}`),
      ...readdirSync(join(SRC, 'canvas')).filter((f) => f.endsWith('.tsx')).map((f) => `canvas/${f}`),
      'App.tsx',
    ];
    const found: Record<string, string[]> = {};
    for (const f of files) {
      const raw = read(f).match(/<(button|input|select|textarea)\b/g) ?? [];
      if (raw.length) found[f] = raw.sort();
    }
    const allowed = Object.fromEntries(Object.entries(ALLOWED).map(([f, v]) => [f, [...v].sort()]));
    expect(found, 'Use a kit component (Button, IconButton, TextInput, Select, MenuItem…) instead of a raw element').toEqual(allowed);
  });

  it('keeps control styling out of the app stylesheet', () => {
    const css = read('styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
    // The app stylesheet places kit components but never restyles them or defines generic controls.
    const restyled = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, sel]) => /\.ui-(?!resizer|popover|bar-group|bar-caret|spacer|status-dot)/.test(sel))
      .map(([, sel]) => sel.trim());
    expect(restyled, 'Change the component in kit.css instead of overriding it from styles.css').toEqual([]);
    for (const legacy of ['.btn', '.field', '.segmented', '.icon-btn', '.popup', '.menu-item', '.swatch', '.tool', '.modal']) {
      expect(css, `${legacy} is a one-off control style; use the kit`).not.toMatch(new RegExp(`\\${legacy}(?![\\w-])`));
    }
  });

  it('builds kit styles from design tokens only', () => {
    const css = read('ui/kit.css').replace(/\/\*[\s\S]*?\*\//g, '').replace(/url\([^)]*\)/g, '');
    // Colours come from tokens; literal colours are limited to black shadows.
    const literals = (css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).concat(css.match(/rgba?\((?!0 0 0 \/)[^)]*\)/g) ?? []);
    expect(literals).toEqual([]);
  });
});
