# Board file format (`*.board.json`)

The board file is the contract between the editor, the board export, and the
MCP server / Agent Skill planned for step 4. Any agent that can read JSON can
read a board without running the app.

```jsonc
{
  "schema": "infinite-canvas-story/board",
  "version": 1,
  "exportedAt": 1765190000000,
  "board": { /* Board, see below */ },
  "assetData": { "<sha256>": "data:image/png;base64,..." }
}
```

The TypeScript source of truth is [`src/model/types.ts`](../src/model/types.ts).

## Board

| field | meaning |
| --- | --- |
| `id`, `name` | board identity |
| `items` | map of item id to item |
| `order` | draw order, bottom to top |
| `territories` | map of territory id to territory (see below) |
| `grouping` | optional `{ auto, gap }`: whether auto territories are formed and how close (world units) items must be; defaults `{ auto: true, gap: 160 }` |
| `assets` | map of asset id (SHA-256 of the bytes) to `{ mime, size, name, width, height }` |
| `camera` | last view `{ x, y, zoom }`; `x, y` is the world point at the top-left of the screen |

## Items

Every item has a frame in world units: `x, y, w, h`, plus `rotation`
(radians, around the frame center), `opacity` and `locked`.

Every item also carries the fields agents search:

| field | meaning |
| --- | --- |
| `title` | short name, e.g. "Hero enters" |
| `description` | what the item means in the story or flow |
| `tags` | free tags |
| `sources` | `[{ id, url, label, kind: link \| video \| image \| doc \| other, note }]` where the reference came from |
| `territoryIds` | territories this item belongs to (derived from each territory's `memberIds`) |

Item types:

| type | extra fields | editable in step 1 |
| --- | --- | --- |
| `image` | `assetId`, `radius` | yes |
| `gif` | `assetId`, `radius`, `playing` | yes |
| `video` | `assetId`, `radius`, `playing`, `muted`, `loop` | yes |
| `text` | `text`, `fontSize`, `color`, `fill`, `align`, `padding`, `radius` | yes |
| `link` | `url`, `linkTitle`, `fill`, `color`, `radius` | yes |
| `shape` | `shape: rect \| ellipse \| triangle \| diamond`, `fill`, `stroke`, `strokeWidth`, `radius` | yes |
| `arrow` | `start`/`end` (`{ itemId?, anchor?, point }`), `bend`, `strokeWidth`, `color`, `dash`, `startHead`/`endHead` (`none \| arrow \| dot`), `label`, optional `via` (extra points, relative to `x`/`y` like `point`) and `curved` (smooth curve through `via`). A line is an arrow with no heads. | yes |
| `stroke` | `points: [x, y, pressure][]`, `strokeWidth`, `color`, `smoothing` | yes |
| `path` | `nodes: [{ point, handleIn, handleOut, kind: corner \| smooth \| symmetric }]`, `closed`, `strokeWidth`, `color`, `fill`, `cornerRadius` | yes |

Points of `arrow`, `stroke` and `path` are relative to the item's `x, y`.
`bend` curves an arrow: the curve's midpoint sits `bend` units off the
straight line (positive = to the left going from start to end). An arrow's
`start.point` / `end.point` are always kept up to date with where the end
actually is, so a reader that ignores bindings still draws it correctly. With `via` points the line runs through them instead and `bend` is ignored; the points keep their world position when connected items move.

An arrow end bound to an item stores that item's id and an anchor in 0..1
frame coordinates, so the arrow follows the item when it moves. Arrows are how
the story flow is read: `start.itemId` comes before `end.itemId`.

## Territories

```ts
{ id, name, color, mode: 'auto' | 'manual', memberIds, description }
```

A territory is a colored region on the board map: a named part of the story.

- `auto` territories follow the layout. Items (not arrows) whose bounding
  boxes are within `grouping.gap` of each other, or that an arrow connects,
  form one territory when there are at least two of them. They are recomputed
  whenever items change; a territory keeps its id, name, color and
  description while it still shares most members with the new grouping.
- `manual` territories keep their `memberIds` as given. Their items are left
  out of auto grouping. Pinning an auto territory turns it manual.
- `description` is free text about that part of the story, for people and
  agents.

`memberIds` is the source of truth; items' `territoryIds` mirror it. The
region drawn on the canvas is derived (a soft outline around the members) and
is not stored.

## Assets (the library)

`board.assets` is the board's asset library. An asset can sit in the library
without any item on the canvas using it, for example images an agent gathered
for you to sort through. Fields beyond the file info:

| field | meaning |
| --- | --- |
| `addedBy` | `user` or `agent` |
| `addedAt` | timestamp |
| `sourceUrl` | where it was found |
| `description`, `tags` | why it was gathered / what it is |
| `territoryIds` | manual territory membership while unplaced |

An asset is "placed" when an `image`, `gif` or `video` item references it by
`assetId`. The editor groups the library by placement, type, source or
territory (from the items using it plus `territoryIds`).

Binary files are content addressed by SHA-256, so the same image dropped twice
is stored once. In the browser they live in IndexedDB (`infinite-canvas-story`
database, `assets` store); in a board file they are inlined in `assetData` as
data URLs.
