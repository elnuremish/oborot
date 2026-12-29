// 122 frames from the supplied animation, retimed to a 3.05 s orbit.
// Two padded 8×8 sheets avoid edge bleed and decoder resets.
export const FRAME_COUNT = 122;
export const FRAME_RATE = 40;
export const TILE_SIZE = 384;
export const TILE_STRIDE = 388;
export const ATLAS_SIZE = 3104;
export const DURATION = FRAME_COUNT / FRAME_RATE;

export const atlasImages = [new Image(), new Image()];
atlasImages[0].src = new URL('../../assets/textures/portrait-atlas-1.webp', import.meta.url).href;
atlasImages[1].src = new URL('../../assets/textures/portrait-atlas-2.webp', import.meta.url).href;
export const atlasReady = Promise.all(atlasImages.map(image => image.decode()));

export function frameAt(time, reduceMotion) {
  const position = reduceMotion ? 0 : ((time * FRAME_RATE % FRAME_COUNT) + FRAME_COUNT) % FRAME_COUNT;
  const a = Math.floor(position);
  const b = (a + 1) % FRAME_COUNT;
  return { a, b, mix: position - a };
}

export function tileAt(index) {
  const n = index % 64;
  return {
    atlas: Math.floor(index / 64),
    x: n % 8 * TILE_STRIDE + 2,
    y: Math.floor(n / 8) * TILE_STRIDE + 2
  };
}
