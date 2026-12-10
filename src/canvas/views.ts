import { canvasInk, canvasShapeFill, canvasShapeStroke } from '../theme/theme';
import { Container, Graphics, Sprite, Text, Texture, VideoSource } from 'pixi.js';
import { GifSprite } from 'pixi.js/gif';
import type {
  ArrowItem,
  GifItem,
  ImageItem,
  Item,
  LinkItem,
  PathItem,
  ShapeItem,
  StrokeItem,
  TextItem,
  VideoItem,
  Vec2,
} from '../model/types';
import { domainOf, shapePolygon } from '../model/factory';
import { VGraphics } from './vgraphics';
import { arrowControl, arrowPoints, isZero, len, lerp, mul, pointAlong, quadAt, sub } from '../model/curves';
import getStroke from 'perfect-freehand';
import { gifSource, imageTiles, videoElement } from './media';
import { FONT_FAMILY, linkMetaStyle, linkTitleStyle, textStyleFor } from './textStyle';

/** One Pixi display object tree per board item. */
export abstract class ItemView<T extends Item = Item> {
  readonly root = new Container();
  protected destroyed = false;
  /** Settles once the item's media (if any) has loaded or failed, so pictures of the board are complete. */
  ready: Promise<void> = Promise.resolve();

  constructor(public item: T) {
    this.root.label = item.id;
  }

  update(item: T) {
    const prev = this.item;
    this.item = item;
    this.applyFrame();
    this.draw(item, prev);
  }

  protected applyFrame() {
    const it = this.item;
    this.root.pivot.set(it.w / 2, it.h / 2);
    this.root.position.set(it.x + it.w / 2, it.y + it.h / 2);
    this.root.rotation = it.rotation;
    this.root.alpha = it.opacity;
  }

  abstract draw(item: T, prev?: T): void;

  protected detail = 1;

  /** Re-tessellate vector graphics for the zoom level (see VGraphics). */
  setDetail(k: number) {
    if (this.detail === k || this.destroyed) return;
    this.detail = k;
    const visit = (c: Container) => {
      for (const ch of c.children) {
        if (ch instanceof VGraphics) ch.setDetail(k);
        if (ch instanceof Container) visit(ch);
      }
      if (c.mask instanceof VGraphics) c.mask.setDetail(k);
    };
    visit(this.root);
    this.draw(this.item);
  }

  /** Called when zoom settles so text stays crisp. */
  setTextResolution(_r: number) {}

  /** Hide content while it is edited by an HTML overlay. */
  setEditing(_editing: boolean) {}

  destroy() {
    this.destroyed = true;
    this.root.destroy({ children: true });
  }
}

function roundedMask(g: Graphics, w: number, h: number, r: number) {
  g.clear().roundRect(0, 0, w, h, Math.min(r, w / 2, h / 2)).fill(0xffffff);
}

/** Shared base for image / gif / video: placeholder, sprite, rounded mask. */
abstract class MediaView<T extends ImageItem | GifItem | VideoItem> extends ItemView<T> {
  protected placeholder = new VGraphics();
  protected display: Container | null = null;
  protected mask = new VGraphics();

  constructor(item: T) {
    super(item);
    this.root.addChild(this.placeholder);
    this.applyFrame();
    this.draw(item);
    this.ready = this.load().catch(() => {});
  }

  protected abstract createDisplay(): Promise<Container | null>;

  private async load() {
    const d = await this.createDisplay();
    if (!d) {
      this.drawPlaceholder(true);
      return;
    }
    if (this.destroyed) {
      d.destroy();
      return;
    }
    this.display = d;
    this.root.addChild(d, this.mask);
    this.placeholder.visible = false;
    this.draw(this.item);
  }

  private drawPlaceholder(failed = false) {
    const { w, h, radius } = this.item;
    this.placeholder
      .clear()
      .roundRect(0, 0, w, h, radius)
      .fill(failed ? 0xf3d6d6 : 0xe9e6e0)
      .stroke({ width: 1, color: 0xd4d0c8 });
  }

  draw(item: T) {
    if (!this.display) {
      this.drawPlaceholder();
      return;
    }
    this.display.width = item.w;
    this.display.height = item.h;
    if (item.radius > 0) {
      roundedMask(this.mask, item.w, item.h, item.radius);
      this.mask.visible = true;
      this.display.mask = this.mask;
    } else {
      this.display.mask = null;
      this.mask.visible = false;
    }
  }
}

export class ImageView extends MediaView<ImageItem> {
  protected async createDisplay() {
    const img = await imageTiles(this.item.assetId);
    if (!img) return null;
    if (img.tiles.length === 1) return new Sprite(img.tiles[0].texture);
    // Too large for one texture: lay the tiles out at their pixel positions.
    const c = new Container();
    for (const t of img.tiles) {
      const s = new Sprite(t.texture);
      s.position.set(t.x, t.y);
      c.addChild(s);
    }
    return c;
  }
}

export class GifView extends MediaView<GifItem> {
  protected async createDisplay() {
    const src = await gifSource(this.item.assetId);
    return src ? new GifSprite({ source: src, autoPlay: this.item.playing, loop: true }) : null;
  }

  draw(item: GifItem) {
    super.draw(item);
    const g = this.display as GifSprite | null;
    if (!g) return;
    if (item.playing && !g.playing) g.play();
    if (!item.playing && g.playing) g.stop();
  }

  destroy() {
    (this.display as GifSprite | null)?.stop();
    super.destroy();
  }
}

export class VideoView extends MediaView<VideoItem> {
  private video: HTMLVideoElement | null = null;

  protected async createDisplay() {
    const v = await videoElement(this.item.assetId);
    if (!v) return null;
    this.video = v;
    const source = new VideoSource({
      resource: v,
      autoPlay: false,
      loop: this.item.loop,
      muted: this.item.muted,
    });
    return new Sprite(new Texture({ source }));
  }

  draw(item: VideoItem) {
    super.draw(item);
    const v = this.video;
    if (!v) return;
    v.loop = item.loop;
    v.muted = item.muted;
    if (item.playing && v.paused) v.play().catch(() => {
      // Unmuted autoplay can be blocked; fall back to muted playback.
      v.muted = true;
      void v.play().catch(() => {});
    });
    if (!item.playing && !v.paused) v.pause();
  }

  destroy() {
    if (this.video) {
      this.video.pause();
      this.video.removeAttribute('src');
      this.video.load();
    }
    const tex = (this.display as Sprite | null)?.texture;
    super.destroy();
    tex?.destroy(true);
  }
}

function themedText(item: TextItem): TextItem {
  return item.fill === 'transparent' ? { ...item, color: canvasInk(item.color) } : item;
}

export class TextView extends ItemView<TextItem> {
  private bg = new VGraphics();
  private text: Text;

  constructor(item: TextItem) {
    super(item);
    this.text = new Text({ text: item.text, style: textStyleFor(themedText(item)), resolution: 2 });
    this.root.addChild(this.bg, this.text);
    this.update(item);
  }

  draw(item: TextItem, prev?: TextItem) {
    this.bg.clear();
    if (item.fill !== 'transparent') this.bg.roundRect(0, 0, item.w, item.h, item.radius).fill(item.fill);
    if (
      !prev ||
      prev.fontSize !== item.fontSize ||
      prev.color !== item.color ||
      prev.align !== item.align ||
      prev.w !== item.w ||
      prev.padding !== item.padding
    ) {
      this.text.style = textStyleFor(themedText(item));
    }
    this.text.text = item.text || '';
    const inner = item.w - item.padding * 2;
    const ox = item.align === 'center' ? (inner - this.text.width) / 2 : item.align === 'right' ? inner - this.text.width : 0;
    this.text.position.set(item.padding + Math.max(0, ox), item.padding);
  }

  setTextResolution(r: number) {
    // A small note made while zoomed in needs many pixels per unit to stay sharp; a huge one made zoomed out needs few.
    const fit = fitTextResolution(r, Math.max(this.item.w, this.item.h));
    if (this.text.resolution !== fit) this.text.resolution = fit;
  }

  setEditing(editing: boolean) {
    this.text.visible = !editing;
  }
}

export class LinkView extends ItemView<LinkItem> {
  private bg = new VGraphics();
  private icon = new VGraphics();
  private title: Text;
  private meta: Text;

  constructor(item: LinkItem) {
    super(item);
    this.title = new Text({ text: '', style: linkTitleStyle(item), resolution: 2 });
    this.meta = new Text({ text: '', style: linkMetaStyle(item), resolution: 2 });
    this.meta.alpha = 0.55;
    this.root.addChild(this.bg, this.icon, this.title, this.meta);
    this.update(item);
  }

  draw(item: LinkItem) {
    const { w, h, radius } = item;
    const isVideo = /youtube\.com|youtu\.be|vimeo\.com/.test(item.url);
    this.bg.clear().roundRect(0, 0, w, h, radius).fill(item.fill).stroke({ width: 1, color: 0x000000, alpha: 0.12 });
    // Icon tile: play triangle for videos, chain-link glyph otherwise.
    const ix = 16;
    const iy = 16;
    this.icon.clear().roundRect(ix, iy, 40, 40, 8).fill(isVideo ? 0xe8443a : 0x3a6ee8);
    if (isVideo) this.icon.poly([ix + 15, iy + 11, ix + 15, iy + 29, ix + 30, iy + 20]).fill(0xffffff);
    else {
      this.icon.roundRect(ix + 8, iy + 15, 16, 10, 5).stroke({ width: 2.5, color: 0xffffff });
      this.icon.roundRect(ix + 16, iy + 15, 16, 10, 5).stroke({ width: 2.5, color: 0xffffff });
    }
    this.title.style = linkTitleStyle(item);
    this.meta.style = linkMetaStyle(item);
    this.title.text = clampLines(item.linkTitle || item.title || domainOf(item.url), 2, 60);
    this.meta.text = truncate(domainOf(item.url), Math.max(8, Math.floor((w - 80) / 7)));
    this.title.position.set(68, 14);
    this.meta.position.set(68, Math.min(h - 26, 14 + this.title.height + 4));
  }

  setTextResolution(r: number) {
    this.title.resolution = Math.min(4, Math.max(1, r));
    this.meta.resolution = Math.min(4, Math.max(1, r));
  }
}

const truncate = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const clampLines = (s: string, _lines: number, chars: number) => truncate(s.replace(/\s+/g, ' '), chars);

// --- Step 2 item types: drawn read-only now so boards made later still render. ---

/** Outline polygon for a freehand stroke (pressure-aware). */
export function strokeOutline(item: Pick<StrokeItem, 'points' | 'strokeWidth' | 'smoothing'>, last = true): number[] {
  const pts = item.points;
  const simulate = pts.every((p) => Math.abs(p[2] - 0.5) < 1e-3);
  const outline = getStroke(pts, {
    size: item.strokeWidth,
    thinning: 0.55,
    smoothing: item.smoothing,
    streamline: 0.35 + item.smoothing * 0.3,
    simulatePressure: simulate,
    last,
  });
  return outline.flat();
}

export class StrokeView extends ItemView<StrokeItem> {
  private g = new VGraphics();
  constructor(item: StrokeItem) {
    super(item);
    this.root.addChild(this.g);
    this.update(item);
  }
  draw(item: StrokeItem, prev?: StrokeItem) {
    if (prev && prev.points === item.points && prev.strokeWidth === item.strokeWidth && prev.smoothing === item.smoothing && prev.color === item.color && prev.w === item.w && prev.h === item.h) return;
    this.g.clear();
    if (!item.points.length) return;
    if (item.points.length === 1) {
      const [x, y] = item.points[0];
      this.g.circle(x, y, item.strokeWidth / 2).fill(canvasInk(item.color));
      return;
    }
    const poly = strokeOutline(item);
    if (poly.length < 6) return;
    // Smooth outline: quadratic curves through midpoints of the outline points.
    const n = poly.length / 2;
    const P = (i: number) => ({ x: poly[(i % n) * 2], y: poly[(i % n) * 2 + 1] });
    const g = this.g;
    const m0 = lerp(P(0), P(1), 0.5);
    g.moveTo(m0.x, m0.y);
    for (let i = 1; i <= n; i++) {
      const p = P(i);
      const m = lerp(p, P(i + 1), 0.5);
      g.quadraticCurveTo(p.x, p.y, m.x, m.y);
    }
    g.closePath().fill(canvasInk(item.color));
  }
}

/** Build a pen path into a Graphics (shared by the view and the editing overlay). */
export function tracePath(g: Graphics, item: Pick<PathItem, 'nodes' | 'closed' | 'cornerRadius'>) {
  const n = item.nodes;
  if (n.length < 2) return false;
  const P = (i: number) => n[(i + n.length) % n.length];
  const straightAt = (i: number) => {
    const k = P(i);
    return k.kind === 'corner' && isZero(k.handleIn) && isZero(k.handleOut) && isZero(P(i - 1).handleOut) && isZero(P(i + 1).handleIn);
  };
  const r = item.cornerRadius;
  const rounded = (i: number) => r > 0 && straightAt(i) && (item.closed || (i > 0 && i < n.length - 1));
  // Start: for a closed path that starts on a rounded corner, begin mid-way along the first edge.
  let start = n[0].point;
  if (item.closed && rounded(0)) start = lerp(n[0].point, n[1].point, 0.5);
  g.moveTo(start.x, start.y);
  const count = item.closed ? n.length : n.length - 1;
  const first = item.closed && rounded(0) ? 1 : 1;
  for (let s = first - 1; s < count; s++) {
    const a = P(s);
    const b = P(s + 1);
    const bi = (s + 1) % n.length;
    if (isZero(a.handleOut) && isZero(b.handleIn)) {
      if (rounded(bi) && !(bi === 0 && !item.closed)) {
        const c = P(bi + 1).point;
        g.arcTo(b.point.x, b.point.y, c.x, c.y, r);
      } else g.lineTo(b.point.x, b.point.y);
    } else {
      g.bezierCurveTo(a.point.x + a.handleOut.x, a.point.y + a.handleOut.y, b.point.x + b.handleIn.x, b.point.y + b.handleIn.y, b.point.x, b.point.y);
    }
  }
  if (item.closed) {
    if (rounded(0)) g.lineTo(start.x, start.y);
    g.closePath();
  }
  return true;
}

export class PathView extends ItemView<PathItem> {
  private g = new VGraphics();
  constructor(item: PathItem) {
    super(item);
    this.root.addChild(this.g);
    this.update(item);
  }
  draw(item: PathItem) {
    const g = this.g.clear();
    if (!tracePath(g, item)) {
      if (item.nodes[0]) g.circle(item.nodes[0].point.x, item.nodes[0].point.y, Math.max(2, item.strokeWidth)).fill(canvasInk(item.color));
      return;
    }
    if (item.closed && item.fill !== 'transparent') g.fill(item.fill);
    if (item.strokeWidth > 0) g.stroke({ width: item.strokeWidth, color: canvasInk(item.color), cap: 'round', join: 'round' });
  }
}

export class ArrowView extends ItemView<ArrowItem> {
  private g = new VGraphics();
  private labelBg = new VGraphics();
  private label: Text;
  constructor(item: ArrowItem) {
    super(item);
    this.label = new Text({ text: '', style: { fontFamily: FONT_FAMILY, fontSize: 14, fill: '#1f1d1a' }, resolution: 2 });
    this.root.addChild(this.g, this.labelBg, this.label);
    this.update(item);
  }
  protected applyFrame() {
    this.root.pivot.set(0, 0);
    this.root.rotation = 0;
    this.root.position.set(this.item.x, this.item.y);
    this.root.alpha = this.item.opacity;
  }
  draw(item: ArrowItem) {
    const a = item.start.point;
    const b = item.end.point;
    const w = item.strokeWidth;
    const k = item.scale ?? 1;
    const head = 6 * k + w * 2.2;
    const pts = arrowPoints(item, a, b, { x: 0, y: 0 });
    // Tangents at the ends for the heads.
    const tA = sub(pts[0], pts[1]);
    const tB = sub(pts[pts.length - 1], pts[pts.length - 2]);
    const trim = (p: Vec2, t: Vec2, kind: ArrowItem['endHead']) => {
      if (kind !== 'arrow') return p;
      const L = len(t) || 1;
      return sub(p, mul(t, (head * 0.6) / L));
    };
    const line = [...pts];
    line[0] = trim(pts[0], tA, item.startHead);
    line[line.length - 1] = trim(pts[pts.length - 1], tB, item.endHead);
    const g = this.g.clear();
    strokeDashed(g, line, item.dash, w, k);
    g.stroke({ width: w, color: canvasInk(item.color), cap: 'round', join: 'round' });
    const drawHead = (p: Vec2, t: Vec2, kind: ArrowItem['endHead']) => {
      if (kind === 'arrow') {
        const ang = Math.atan2(t.y, t.x);
        g.poly([
          p.x,
          p.y,
          p.x - head * Math.cos(ang - 0.42),
          p.y - head * Math.sin(ang - 0.42),
          p.x - head * Math.cos(ang + 0.42),
          p.y - head * Math.sin(ang + 0.42),
        ]).fill(canvasInk(item.color));
      } else if (kind === 'dot') g.circle(p.x, p.y, w * 1.6 + 2).fill(canvasInk(item.color));
    };
    drawHead(pts[pts.length - 1], tB, item.endHead);
    drawHead(pts[0], tA, item.startHead);

    // Label pill at the curve's midpoint.
    this.label.text = item.label;
    if (this.label.style.fontSize !== 14 * k) this.label.style.fontSize = 14 * k;
    this.labelBg.clear();
    this.label.visible = !!item.label;
    if (item.label) {
      const mid = item.via?.length ? pointAlong(pts, 0.5) : item.bend ? quadAt(a, arrowControl(a, b, item.bend), b, 0.5) : lerp(a, b, 0.5);
      const pw = this.label.width + 14 * k;
      const ph = this.label.height + 6 * k;
      this.labelBg.roundRect(mid.x - pw / 2, mid.y - ph / 2, pw, ph, ph / 2).fill('#ffffff').stroke({ width: k, color: item.color, alpha: 0.35 });
      this.label.position.set(mid.x - this.label.width / 2, mid.y - this.label.height / 2);
    }
  }
  setTextResolution(r: number) {
    this.label.resolution = fitTextResolution(r, 240 * (this.item.scale ?? 1));
  }
  setEditing(editing: boolean) {
    this.label.visible = !editing && !!this.item.label;
    this.labelBg.visible = !editing;
  }
}

/** Text resolution capped so a text texture of this side (canvas units) stays within a sane pixel size. */
function fitTextResolution(wanted: number, side: number): number {
  return Math.max(0.25, Math.min(wanted, 4096 / Math.max(1, side)));
}

/** Polyline into `g` as solid, dashed or dotted (caller strokes). */
function strokeDashed(g: Graphics, pts: Vec2[], dash: ArrowItem['dash'], w: number, k = 1) {
  if (dash === 'solid') {
    g.moveTo(pts[0].x, pts[0].y);
    for (const p of pts.slice(1)) g.lineTo(p.x, p.y);
    return;
  }
  const on = dash === 'dashed' ? w * 3 + 6 * k : 0.1 * k;
  const off = dash === 'dashed' ? w * 2 + 6 * k : w * 2 + 2 * k;
  let drawing = true;
  let left = on;
  g.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    let a = pts[i - 1];
    const b = pts[i];
    let seg = len(sub(b, a));
    while (seg > 0) {
      const step = Math.min(seg, left);
      const p = lerp(a, b, step / len(sub(b, a)));
      if (drawing) g.lineTo(p.x, p.y);
      else g.moveTo(p.x, p.y);
      seg -= step;
      left -= step;
      a = p;
      if (left <= 1e-6) {
        drawing = !drawing;
        left = drawing ? on : off;
      }
    }
  }
}

export class ShapeView extends ItemView<ShapeItem> {
  private g = new VGraphics();
  constructor(item: ShapeItem) {
    super(item);
    this.root.addChild(this.g);
    this.update(item);
  }
  draw(item: ShapeItem) {
    const { w, h } = item;
    const g = this.g.clear();
    const poly = shapePolygon(item.shape, w, h);
    if (poly) g.poly(poly.flatMap((p) => [p.x, p.y]), true);
    else if (item.shape === 'ellipse') g.ellipse(w / 2, h / 2, w / 2, h / 2);
    else g.roundRect(0, 0, w, h, Math.min(item.radius, w / 2, h / 2));
    if (item.fill !== 'transparent') g.fill(canvasShapeFill(item.fill));
    if (item.strokeWidth > 0 && item.stroke !== 'transparent')
      g.stroke({ width: item.strokeWidth, color: canvasShapeStroke(item.stroke), alignment: 0.5 });
  }
}

export function createView(item: Item): ItemView {
  switch (item.type) {
    case 'image':
      return new ImageView(item);
    case 'gif':
      return new GifView(item);
    case 'video':
      return new VideoView(item);
    case 'text':
      return new TextView(item);
    case 'link':
      return new LinkView(item);
    case 'stroke':
      return new StrokeView(item);
    case 'path':
      return new PathView(item);
    case 'arrow':
      return new ArrowView(item);
    case 'shape':
      return new ShapeView(item);
  }
}
