# Infinite Canvas Story

An infinite-canvas mood board for describing story flows, web animation
sequences, transitions and other behaviors, so an AI agent can read the board
and get closer to your vision.

Built with Vite, React, TypeScript and PixiJS (WebGL). Everything is stored
locally in your browser (IndexedDB) and can be exported as a single
`.board.json` file.

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # type check + production build in dist/
```

## What works (step 1: foundation canvas)

- Infinite canvas: scroll to pan, Ctrl/⌘ + scroll or pinch to zoom, hold
  Space (or the Pan tool, or middle/right mouse) to drag the view.
- Drop or paste images, GIFs (animated) and videos (muted loop), or use the
  media button in the bottom dock.
- Left panel: prebuilt components (arrow, line, rectangle, circle) to click
  or drag onto the canvas, and the asset library. The library holds every
  file on the board, placed or not (an agent can gather images there for
  you), with search and grouping by status, type, source or territory.
- Text notes: double-click empty space, or the T tool. Edit in place.
- Link cards: paste a URL, drop a link, or use the link button in the bottom dock.
- Select (click, Shift-click, drag a box), move, resize from any handle,
  rotate from the top handle (Shift snaps to 15°). Media keeps its aspect
  ratio unless you hold Shift.
- Right-side inspector for the selection: position, size, rotation,
  opacity, corner radius, text and colors, video/GIF playback, link URL, and
  the story fields agents read later (title, description, tags, sources).
- Undo / redo, duplicate, copy / paste, bring to front / send to back, lock.
- Autosave to IndexedDB; **Export board** downloads a self-contained
  `.board.json` with images inlined; **Import** loads one.

### Shortcuts

| keys | action |
| --- | --- |
| V / H / T | select / pan / text tool |
| Delete, Backspace | delete selection |
| ⌘/Ctrl Z, ⌘/Ctrl ⇧ Z | undo, redo |
| ⌘/Ctrl D, C, X, V | duplicate, copy, cut, paste |
| ⌘/Ctrl A | select all |
| Enter | edit selected text note |
| ] / [ (Alt for one step) | bring to front / send to back |
| arrows (Shift ×10) | nudge |
| ⌘/Ctrl + / − / 0 | zoom in / out / 100% |
| Shift 1 / Shift 2 | fit everything / fit selection |

## Roadmap

1. **Foundation canvas** (this step).
2. Drawing and story tools: arrows that snap node to node, freehand strokes,
   pen-tool paths with corner / curve points, all editable in the inspector.
3. Territories and navigation: grouping by proximity or manual reference,
   map-style colored regions that appear as you zoom out, minimap and legend.
4. Agent access: a standard MCP server plus an Agent Skill (`SKILL.md`), so
   any compatible agent can list, search and read the board.

## Code map

- `src/model/` board data model (`types.ts` is the contract), factories, geometry
- `src/store/` editor state with undo history (zustand)
- `src/canvas/` Pixi renderer, item views, pointer/keyboard interaction
- `src/ui/` toolbar, inspector, top bar
- `src/persist/` IndexedDB, autosave, board file import/export
- `docs/board-format.md` the board file format for agents and tools
