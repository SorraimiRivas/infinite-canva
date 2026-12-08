---
name: infinite-canvas-story
description: Read, search, look at and build Infinite Canvas Story boards (an infinite-canvas mood board for story flows and animations) through its MCP server. Use when the user asks about their story board, wants references gathered onto it, wants a flow laid out or explained, or wants items grouped into areas.
license: MIT
compatibility: Needs the infinite-canvas-story MCP server (stdio) and, for live boards and pictures, the board app open in a browser on the same machine.
---

# Infinite Canvas Story boards

The board is an infinite canvas where the user plans a story or an animation:
images, GIFs, videos, text notes, link cards, shapes and drawings, joined by
**arrows that show the flow** (what leads to what). Nearby or connected items
form colored **areas** (territories) like regions on a game map. Every item
can carry a title, description, tags and sources (reference links), and every
area has a name and a description. Those fields are what you search and what
you should fill in.

The MCP server's tools act on the board that is open in the user's browser,
immediately. The user sees each change and can undo it with ⌘/Ctrl+Z.

## First steps

1. Call `board_overview`. It returns the areas, the flow as
   `Title [id] → Title [id] (label)` lines, item counts and library stats.
2. If it says no board is open, ask the user to open the board app in their
   browser (it connects by itself within a few seconds) and try again. Do not
   retry in a loop.
3. Use `view_board` (whole board, one `areaId`, or `itemIds`) when the visual
   layout matters. Use `view_image` to look at a specific image, GIF or video.

## Finding things

- `search_board` is keyword search across titles, text, descriptions, tags,
  links, sources, area names and unplaced library assets. It is not semantic:
  try two or three phrasings and synonyms ("storm", "rain", "weather").
- `list_items` filters by `type`, `areaId` or `tag`; page with `offset`.
- `get_item` gives one item in full plus its incoming and outgoing arrows.
  Follow `outgoing` to walk the story forward.
- Images often have no text. Look at them with `view_image` before
  describing them, and offer to write what you saw into their `description`.

## Building on the board

- Notes: `add_note` for beats, scenes, captions and questions. Give a short
  `title`; keep `text` to a few lines.
- References: `add_link` for pages and videos. `add_images` downloads images,
  GIFs or videos by URL into the library (with `description`, `tags` and
  `sourceUrl` saying where and why). Use `place: false` to hand the user a
  batch to sort in the library instead of cluttering the canvas.
- Flow: `connect_items` from an earlier beat to a later one. Labels are short
  ("then", "cut to", "3 s later", "meanwhile").
- Placement: pass `near` (an item id) or `areaId` so related things land
  together. Items placed near each other join the same auto area. Without
  either, new material goes to the right of everything. Only pass `x`/`y`
  when the user asks for an exact position.
- Areas: `set_area` with `itemIds` creates a manual area; with `id` it renames,
  describes, recolors or pins one. Name areas after story parts ("Act 1: The
  storm") and describe what happens there.
- Annotate rather than replace: `update_item` to add a `description`, `tags`
  or `addSources`. Don't rewrite the user's own text unless asked.

## Guardrails

- Delete only when the user asked, and name what you will delete first.
  Locked items cannot be changed.
- Don't move or resize the user's items unless asked; add new items beside
  them instead.
- Batch sensibly: up to about 24 images per `add_images` call. Prefer fewer,
  well-described references over many unlabeled ones.
- After a set of changes, tell the user what you added and where (area name
  or nearby item), so they can find it on the canvas.

## Example: gather references for a scene

1. `board_overview` → find the area for the scene, e.g. "Act 2: The chase".
2. `search_board` for what is already there; `view_board` with that `areaId`.
3. Find images on the web with your own tools, then `add_images` with
   `areaId`, a `description` per image and its `sourceUrl`.
4. `add_note` with the scene's beats, `connect_items` between beats.
5. `set_area` to update the area's description with what the scene now holds.
