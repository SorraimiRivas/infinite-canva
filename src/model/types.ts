/**
 * Board data model.
 *
 * This is the single source of truth for the editor, the board file export,
 * and (in step 4) the MCP server that lets any agent read the board.
 * Keep it plain JSON: no class instances, no functions, no Maps.
 *
 * Coordinates are world units (1 unit = 1 CSS px at zoom 1).
 * Every item has an axis-aligned frame (x, y, w, h) plus a rotation in
 * radians around the frame's center. Items with their own geometry
 * (arrow, stroke, path) store points relative to (x, y) and keep the frame
 * equal to their bounding box.
 */

export const BOARD_SCHEMA = 'infinite-canvas-story/board';
export const BOARD_VERSION = 1;

export type Id = string;

export interface Vec2 {
  x: number;
  y: number;
}

/** Where a reference came from: a link, a video, a doc, etc. */
export interface Source {
  id: Id;
  url: string;
  label?: string;
  kind: 'link' | 'video' | 'image' | 'doc' | 'other';
  note?: string;
}

/** Fields every item shares. These are what agents search and read. */
export interface BaseItem {
  id: Id;
  type: ItemType;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Radians, around the frame center. */
  rotation: number;
  /** 0..1 */
  opacity: number;
  locked: boolean;
  /** Short human name, e.g. "Hero enters the frame". */
  title: string;
  /** Free text: what this item means in the story or flow. */
  description: string;
  /** Where the reference came from. */
  sources: Source[];
  tags: string[];
  /** Manual territory membership (step 3). Auto membership is computed, not stored here. */
  territoryIds: Id[];
  createdAt: number;
  updatedAt: number;
}

export interface ImageItem extends BaseItem {
  type: 'image';
  assetId: Id;
  radius: number;
}

export interface GifItem extends BaseItem {
  type: 'gif';
  assetId: Id;
  radius: number;
  playing: boolean;
}

export interface VideoItem extends BaseItem {
  type: 'video';
  assetId: Id;
  radius: number;
  playing: boolean;
  muted: boolean;
  loop: boolean;
}

export interface TextItem extends BaseItem {
  type: 'text';
  text: string;
  fontSize: number;
  color: string;
  /** Card background; 'transparent' for bare text. */
  fill: string;
  align: 'left' | 'center' | 'right';
  padding: number;
  radius: number;
}

export interface LinkItem extends BaseItem {
  type: 'link';
  url: string;
  /** Title shown on the card (falls back to the domain). */
  linkTitle: string;
  fill: string;
  color: string;
  radius: number;
}

export type ShapeKind = 'rect' | 'ellipse' | 'triangle' | 'diamond';

/** Basic shape, drawn by dragging with the shape tool. */
export interface ShapeItem extends BaseItem {
  type: 'shape';
  shape: ShapeKind;
  /** 'transparent' for no fill. */
  fill: string;
  stroke: string;
  strokeWidth: number;
  /** Rect corner radius. */
  radius: number;
}

/** An arrow end either floats at a point or is bound to another item. */
export interface ArrowEnd {
  /** Bound item, if any. */
  itemId?: Id;
  /** Anchor on the bound item's frame, 0..1 in each axis (0.5, 0.5 = center). */
  anchor?: Vec2;
  /** Point relative to the arrow's (x, y); used when unbound and as cache when bound. */
  point: Vec2;
}

/**
 * Connectors that describe how the story flows. A line is an arrow with no
 * heads. Binding ends to items arrives in step 2.
 */
export interface ArrowItem extends BaseItem {
  type: 'arrow';
  start: ArrowEnd;
  end: ArrowEnd;
  /** Signed distance of the curve's midpoint from the straight line, in world units. */
  bend: number;
  strokeWidth: number;
  color: string;
  dash: 'solid' | 'dashed' | 'dotted';
  startHead: 'none' | 'arrow' | 'dot';
  endHead: 'none' | 'arrow' | 'dot';
  /** Size step the arrow was made at (see canvas/scale.ts); scales the head, dashes and label. Absent = 1. */
  scale?: number;
  /** Label drawn on the arrow, e.g. "then", "transitions to". */
  label: string;
  /**
   * Extra points the line passes through, between start and end, relative to
   * (x, y) like the end points. They stay where they are when connected items
   * move. When present, `bend` is not used.
   */
  via?: Vec2[];
  /** With `via` points: a smooth curve through them instead of straight segments. */
  curved?: boolean;
}

/** Step 2: freehand strokes. Points are [x, y, pressure] relative to (x, y). */
export interface StrokeItem extends BaseItem {
  type: 'stroke';
  points: [number, number, number][];
  strokeWidth: number;
  color: string;
  /** 0..1, how much the points are smoothed when drawn. */
  smoothing: number;
}

/**
 * Step 2: pen-tool paths, like Photoshop/Illustrator.
 * A corner node has independent (or zero) handles, a smooth node keeps its
 * handles collinear, a symmetric node also keeps them equal length.
 */
export interface PathNode {
  id: Id;
  /** Relative to the item's (x, y). */
  point: Vec2;
  /** Offsets from `point`. Zero vector means no handle. */
  handleIn: Vec2;
  handleOut: Vec2;
  kind: 'corner' | 'smooth' | 'symmetric';
}

export interface PathItem extends BaseItem {
  type: 'path';
  nodes: PathNode[];
  closed: boolean;
  strokeWidth: number;
  color: string;
  fill: string;
  /** Rounds corner nodes when > 0. */
  cornerRadius: number;
}

export type Item =
  | ImageItem
  | GifItem
  | VideoItem
  | TextItem
  | LinkItem
  | ShapeItem
  | ArrowItem
  | StrokeItem
  | PathItem;

export type ItemType = Item['type'];
export type ItemOf<T extends ItemType> = Extract<Item, { type: T }>;

/**
 * Step 3: a territory is a colored region on the map.
 * 'auto' territories are recomputed from proximity/connections;
 * 'manual' ones list members explicitly (items also carry territoryIds).
 */
export interface Territory {
  id: Id;
  name: string;
  color: string;
  mode: 'auto' | 'manual';
  memberIds: Id[];
  description: string;
}

/**
 * A file in the board's asset library. Bytes live in IndexedDB and in the
 * board file. An asset can sit in the library without being placed on the
 * canvas (e.g. images an agent gathered for you to sort through).
 */
export interface AssetMeta {
  /** SHA-256 of the bytes, hex. Identical files share one asset. */
  id: Id;
  mime: string;
  size: number;
  name: string;
  width?: number;
  height?: number;
  /** Who brought it in: you (upload/drop/paste) or an agent through MCP. */
  addedBy?: 'user' | 'agent';
  addedAt?: number;
  /** Where it was found, if known. */
  sourceUrl?: string;
  /** Why it was gathered / what it is. */
  description?: string;
  tags?: string[];
  /** Manual territory membership for library assets (placed items carry their own). */
  territoryIds?: Id[];
}

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface Board {
  schema: typeof BOARD_SCHEMA;
  version: number;
  id: Id;
  name: string;
  createdAt: number;
  updatedAt: number;
  items: Record<Id, Item>;
  /** Draw order, bottom to top. */
  order: Id[];
  territories: Record<Id, Territory>;
  /** How auto territories are formed. Missing means the defaults (auto on, gap 160). */
  grouping?: { auto: boolean; gap: number };
  assets: Record<Id, AssetMeta>;
  camera: Camera;
}

/** The exported .board.json file: the board plus every asset inlined. */
export interface BoardFile {
  schema: typeof BOARD_SCHEMA;
  version: number;
  exportedAt: number;
  board: Board;
  /** assetId -> data URL (base64). */
  assetData: Record<Id, string>;
}
