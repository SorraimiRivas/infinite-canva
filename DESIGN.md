# Design

The full design system (tokens, components, previews and the UX audit) lives in the
[Infinite Canvas Story design system](https://claude.ai/artifact/MLDiEFVhvbLr5CnGN4XPHU).
`src/theme/tokens.css` is generated from its `tokens.json`; change both together.

- North star: Linear for the shell, Figma (but fast) for the editor, the New World map for areas.
- Themes: Night (default) and Day, chosen by `data-theme` on `<html>`; the person can pick Night, Day or System.
- One action colour (`--accent`), `--selection` for the canvas, eight heraldic area hues.
- Inter for the interface, Spectral SC only for area names, JetBrains Mono only for key hints.
- Motion: 80ms hover, 120ms popovers, 160ms panels, 240ms map mode, ease `--ease-out`; reduced motion turns them off.
- Default ink (`#1f1d1a`) on the bare canvas renders in the theme's `--ink`, so strokes stay visible on Night.
