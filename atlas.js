import * as THREE from 'three';

export const GLYPH_COUNT = 6;

/**
 * One horizontal atlas: "0" "1" "*" "+" "@" and a soft glowing dot.
 * Drawn in white so the shader can tint every sprite red.
 */
export function createGlyphAtlas(renderer) {
  const cell = 128;
  const canvas = document.createElement('canvas');
  canvas.width = cell * GLYPH_COUNT;
  canvas.height = cell;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(255,255,255,0.95)';

  const glyphs = ['0', '1', '*', '+', '@'];

  for (let i = 0; i < glyphs.length; i++) {
    const cx = i * cell + cell / 2;
    const cy = cell / 2 + 4;
    ctx.font = '600 86px "IBM Plex Mono", ui-monospace, Menlo, monospace';

    ctx.shadowBlur = 16;
    ctx.globalAlpha = 0.55;
    ctx.fillText(glyphs[i], cx, cy);

    ctx.shadowBlur = 3;
    ctx.globalAlpha = 1;
    ctx.fillText(glyphs[i], cx, cy);
  }

  /* last cell: soft round particle */
  const cx = 5 * cell + cell / 2;
  const cy = cell / 2;
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 1;
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, cell * 0.46);
  grad.addColorStop(0.0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.22, 'rgba(255,255,255,0.92)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.28)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, cell * 0.46, 0, Math.PI * 2);
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  texture.needsUpdate = true;
  return texture;
}

/** Small standalone radial sprite, used by the ambient dust. */
export function createDotTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.3, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}
