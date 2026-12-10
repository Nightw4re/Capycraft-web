import { projectFigure, type SceneProp } from './portraitScene';
import type { Face, Point } from './skinGeometry';

// Original procedural materials for stone, water, cedar, capybara fur, yuzu and foliage.
const colors = [[119, 124, 138], [61, 156, 169], [121, 82, 57], [167, 112, 71], [251, 193, 56], [104, 151, 60], [48, 34, 30]];
export const showcaseTexture = new Uint8ClampedArray(64 * 64 * 4);
for (const [material, color] of colors.entries()) {
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const offset = (y * 64 + material * 8 + x) * 4;
    const variation = ((x * 7 + y * 11 + x * y) % 13) - 6;
    showcaseTexture.set(color.map(channel => channel + variation).concat(255), offset);
  }
}

const boxFaces = [[0, 4, 2], [4, 5, 6], [5, 1, 7], [1, 0, 3], [0, 1, 4], [6, 7, 2]];
export function showcasePropFaces(prop: SceneProp): Face[] {
  const [width, height, depth] = prop.size;
  const project = projectFigure(prop);
  const corners: Point[] = [];
  for (const z of [-depth / 2, depth / 2]) {
    for (const y of [-height, 0]) {
      for (const x of [-width / 2, width / 2]) corners.push(project([x, y, z]));
    }
  }
  return boxFaces.map(([a, b, c]) => ({
    corners: [corners[a], corners[b], corners[c]], texture: [prop.material * 8, 0], width: 8, height: 8,
  }));
}
