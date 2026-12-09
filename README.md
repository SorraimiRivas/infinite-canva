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
- Shapes: one dock tool holds rectangle, ellipse, triangle and diamond (one
  active at a time; R and O pick rectangle and ellipse). Drag on the canvas to
  draw; Shift keeps equal sides, Alt draws from the centre.
- Left panel: the asset library. It holds every
  file on the board, placed or not (an agent can gather images there for
  you), with search and grouping by status, type, source or territory.
- Territories: items placed near each other, or connected by arrows, form
  colored map areas that show as you zoom out and fade as you zoom in. Name,
  recolor and describe an area in the inspector, or make a manual area from a
  selection. The Map panel (bottom right) has a minimap and a legend: click an
  area to fly there.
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
| A / D / P | arrow / draw / pen tool |
| Delete, Backspace | delete selection |
| ⌘/Ctrl Z, ⌘/Ctrl ⇧ Z | undo, redo |
| ⌘/Ctrl D, C, X, V | duplicate, copy, cut, paste |
| ⌘/Ctrl A | select all |
| Enter | edit selected text note |
| ] / [ (Alt for one step) | bring to front / send to back |
| arrows (Shift ×10) | nudge |
| ⌘/Ctrl + / − / 0 | zoom in / out / 100% |
| Shift 1 / Shift 2 | fit everything / fit selection |

## Step 2: drawing and story tools

- **Arrow (A):** drag from one item to another. Each end attaches to the
  item under it and follows it when it moves or resizes. Drag an end handle
  onto another item to reconnect it, or into empty space to free it. Drag
  the middle dot to curve the arrow. Double-click to add a label ("cuts to",
  "then"). Arrow, line or two-way; solid, dashed or dotted.
- **Draw (D):** freehand strokes with pressure (stylus) and smoothing.
- **Pen (P):** click for corner points, click-drag for curve points (Alt
  breaks the handle), click the first point to close, Enter or double-click
  to finish. Double-click a path (or **Edit points** in the inspector) to
  drag points and handles, double-click a point to toggle corner/curve,
  double-click a line to add a point, Delete to remove one. The inspector
  sets the point count (adds or removes points while keeping the shape),
  corner radius, fill, and the selected point's type (corner, smooth,
  symmetric).
- Tool options (width, color, style) live in each tool's popup in the dock.

## Step 4: agent access

Any MCP-capable agent can read, search, look at and build the board while
the app is open: `npm run build:mcp`, add `node mcp/dist/server.mjs` to your
agent's MCP config, open the app, and the top bar shows **Agent connected**.
Agent changes are normal undo steps. See [docs/agents.md](docs/agents.md) for
client setup, the tool list and file mode, and
[skills/infinite-canvas-story/SKILL.md](skills/infinite-canvas-story/SKILL.md)
for the Agent Skill.

## Tests

```sh
npm test            # board operations + the MCP server and its bridge (a few seconds)
npm run test:e2e    # the built app in Chromium with a real agent connection
```

The suite aims at what breaks for real users rather than at coverage: the
agent bridge (handshake, origin check, disconnects, a second tab, a taken
port), edits that must keep a board consistent and undoable, board files, and
every bug found in a live check. The first e2e run needs
`npx playwright install chromium`. Both run on every pull request.

## Roadmap

1. Foundation canvas.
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
- `src/agent/` agent operations shared by the app and the MCP server, bridge host
- `mcp/` MCP server (stdio + localhost bridge to the app)
- `skills/` Agent Skill for any compatible agent
- `src/persist/` IndexedDB, autosave, board file import/export
- `docs/board-format.md` the board file format for agents and tools
