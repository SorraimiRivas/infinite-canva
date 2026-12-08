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
import { domainOf } from '../model/factory';
import { gifSource, imageTexture, videoElement } from './media';
import { linkMetaStyle, linkTitleStyle, textStyleFor } from './textStyle';

/** One Pixi display object tree per board item. */
export abstract class ItemView<T extends Item = Item> {
  readonly root = new Container();
  protected destroyed = false;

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
  protected placeholder = new Graphics();
  protected display: Sprite | null = null;
  protected mask = new Graphics();

  constructor(item: T) {
    super(item);
    this.root.addChild(this.placeholder);
    this.applyFrame();
    this.draw(item);
    void this.load();
  }

  protected abstract createDisplay(): Promise<Sprite | null>;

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
    const tex = await imageTexture(this.item.assetId);
    return tex ? new Sprite(tex) : null;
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
    const tex = this.display?.texture;
    super.destroy();
    tex?.destroy(true);
  }
}

export class TextView extends ItemView<TextItem> {
  private bg = new Graphics();
  private text: Text;

  constructor(item: TextItem) {
    super(item);
    this.text = new Text({ text: item.text, style: textStyleFor(item), resolution: 2 });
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
      this.text.style = textStyleFor(item);
    }
    this.text.text = item.text || '';
    const inner = item.w - item.padding * 2;
    const ox = item.align === 'center' ? (inner - this.text.width) / 2 : item.align === 'right' ? inner - this.text.width : 0;
    this.text.position.set(item.padding + Math.max(0, ox), item.padding);
  }

  setTextResolution(r: number) {
    if (this.text.resolution !== r) this.text.resolution = r;
  }

  setEditing(editing: boolean) {
    this.text.visible = !editing;
  }
}

export class LinkView extends ItemView<LinkItem> {
  private bg = new Graphics();
  private icon = new Graphics();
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
    this.title.resolution = r;
    this.meta.resolution = r;
  }
}

const truncate = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const clampLines = (s: string, _lines: number, chars: number) => truncate(s.replace(/\s+/g, ' '), chars);

// --- Step 2 item types: drawn read-only now so boards made later still render. ---

export class StrokeView extends ItemView<StrokeItem> {
  private g = new Graphics();
  constructor(item: StrokeItem) {
    super(item);
    this.root.addChild(this.g);
    this.update(item);
  }
  protected applyFrame() {
    this.root.position.set(this.item.x, this.item.y);
    this.root.alpha = this.item.opacity;
  }
  draw(item: StrokeItem) {
    this.g.clear();
    const pts = item.points;
    if (!pts.length) return;
    this.g.moveTo(pts[0][0], pts[0][1]);
    for (const p of pts.slice(1)) this.g.lineTo(p[0], p[1]);
    this.g.stroke({ width: item.strokeWidth, color: item.color, cap: 'round', join: 'round' });
  }
}

export class PathView extends ItemView<PathItem> {
  private g = new Graphics();
  constructor(item: PathItem) {
    super(item);
    this.root.addChild(this.g);
    this.update(item);
  }
  protected applyFrame() {
    this.root.position.set(this.item.x, this.item.y);
    this.root.alpha = this.item.opacity;
  }
  draw(item: PathItem) {
    const g = this.g.clear();
    const n = item.nodes;
    if (n.length < 2) return;
    g.moveTo(n[0].point.x, n[0].point.y);
    const seg = (a: (typeof n)[0], b: (typeof n)[0]) =>
      g.bezierCurveTo(
        a.point.x + a.handleOut.x,
        a.point.y + a.handleOut.y,
        b.point.x + b.handleIn.x,
        b.point.y + b.handleIn.y,
        b.point.x,
        b.point.y,
      );
    for (let i = 1; i < n.length; i++) seg(n[i - 1], n[i]);
    if (item.closed) {
      seg(n[n.length - 1], n[0]);
      g.closePath();
      if (item.fill !== 'transparent') g.fill(item.fill);
    }
    g.stroke({ width: item.strokeWidth, color: item.color, cap: 'round', join: 'round' });
  }
}

export class ArrowView extends ItemView<ArrowItem> {
  private g = new Graphics();
  constructor(item: ArrowItem) {
    super(item);
    this.root.addChild(this.g);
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
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    const head = 6 + w * 2.2;
    // Pull the line back under arrow heads so the tip stays sharp.
    const trimA = item.startHead === 'arrow' ? head * 0.6 : 0;
    const trimB = item.endHead === 'arrow' ? head * 0.6 : 0;
    const g = this.g
      .clear()
      .moveTo(a.x + ux * trimA, a.y + uy * trimA)
      .lineTo(b.x - ux * trimB, b.y - uy * trimB)
      .stroke({ width: w, color: item.color, cap: 'round' });
    const drawHead = (p: Vec2, dx: number, dy: number, kind: ArrowItem['endHead']) => {
      if (kind === 'arrow') {
        const ang = Math.atan2(dy, dx);
        g.poly([
          p.x,
          p.y,
          p.x - head * Math.cos(ang - 0.42),
          p.y - head * Math.sin(ang - 0.42),
          p.x - head * Math.cos(ang + 0.42),
          p.y - head * Math.sin(ang + 0.42),
        ]).fill(item.color);
      } else if (kind === 'dot') g.circle(p.x, p.y, w * 1.6 + 2).fill(item.color);
    };
    drawHead(b, ux, uy, item.endHead);
    drawHead(a, -ux, -uy, item.startHead);
  }
}

export class ShapeView extends ItemView<ShapeItem> {
  private g = new Graphics();
  constructor(item: ShapeItem) {
    super(item);
    this.root.addChild(this.g);
    this.update(item);
  }
  draw(item: ShapeItem) {
    const { w, h } = item;
    const g = this.g.clear();
    if (item.shape === 'ellipse') g.ellipse(w / 2, h / 2, w / 2, h / 2);
    else g.roundRect(0, 0, w, h, Math.min(item.radius, w / 2, h / 2));
    if (item.fill !== 'transparent') g.fill(item.fill);
    if (item.strokeWidth > 0 && item.stroke !== 'transparent')
      g.stroke({ width: item.strokeWidth, color: item.stroke, alignment: 0.5 });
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
