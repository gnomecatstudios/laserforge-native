/** Exact PNG round trips for data rasters (depth and edit maps): no color management, no premultiply. */
import type { RasterSource } from 'libopenlaser/shadowbox';

function canvas(width: number, height: number): OffscreenCanvas | HTMLCanvasElement {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

function context(c: OffscreenCanvas | HTMLCanvasElement) {
  const ctx = c.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' }) as
    OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
  if (!ctx) throw new Error('This browser cannot draw images.');
  return ctx;
}

export async function pngToRaster(blob: Blob): Promise<RasterSource> {
  const bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const c = canvas(bitmap.width, bitmap.height);
  const ctx = context(c);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const data = ctx.getImageData(0, 0, c.width, c.height).data;
  return { width: c.width, height: c.height, data };
}

export async function rasterToPng(raster: RasterSource): Promise<Blob> {
  const c = canvas(raster.width, raster.height);
  context(c).putImageData(
    new ImageData(new Uint8ClampedArray(raster.data), raster.width, raster.height),
    0,
    0,
  );
  if (c instanceof HTMLCanvasElement)
    return new Promise((resolve, reject) =>
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode a PNG.'))), 'image/png'),
    );
  return c.convertToBlob({ type: 'image/png' });
}
