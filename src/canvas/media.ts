import { Texture } from 'pixi.js';
import { GifSource } from 'pixi.js/gif';
import { getAsset } from '../persist/db';

/** Shared, lazily loaded image textures and GIF sources keyed by asset id. */
const textures = new Map<string, Promise<Texture | null>>();
const gifs = new Map<string, Promise<GifSource | null>>();
const urls = new Map<string, Promise<string | null>>();

export function assetUrl(assetId: string): Promise<string | null> {
  let p = urls.get(assetId);
  if (!p) {
    p = getAsset(assetId).then((b) => (b ? URL.createObjectURL(b) : null));
    urls.set(assetId, p);
  }
  return p;
}

export function imageTexture(assetId: string): Promise<Texture | null> {
  let p = textures.get(assetId);
  if (!p) {
    p = getAsset(assetId)
      .then(async (blob) => {
        if (!blob) return null;
        const bmp = await createImageBitmap(blob);
        const tex = Texture.from(bmp);
        tex.source.scaleMode = 'linear';
        tex.source.autoGenerateMipmaps = true;
        return tex;
      })
      .catch((e) => {
        console.warn('image load failed', assetId, e);
        return null;
      });
    textures.set(assetId, p);
  }
  return p;
}

export function gifSource(assetId: string): Promise<GifSource | null> {
  let p = gifs.get(assetId);
  if (!p) {
    p = getAsset(assetId)
      .then(async (blob) => (blob ? GifSource.from(await blob.arrayBuffer()) : null))
      .catch((e) => {
        console.warn('gif load failed', assetId, e);
        return null;
      });
    gifs.set(assetId, p);
  }
  return p;
}

/** Videos get one element per item so each can play, pause and mute on its own. */
export async function videoElement(assetId: string): Promise<HTMLVideoElement | null> {
  const url = await assetUrl(assetId);
  if (!url) return null;
  const v = document.createElement('video');
  v.src = url;
  v.muted = true;
  v.loop = true;
  v.playsInline = true;
  v.preload = 'auto';
  await new Promise<void>((resolve) => {
    if (v.readyState >= 2) return resolve();
    v.addEventListener('loadeddata', () => resolve(), { once: true });
    v.addEventListener('error', () => resolve(), { once: true });
  });
  return v.videoWidth ? v : null;
}
