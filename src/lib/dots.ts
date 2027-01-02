/** Map zoom → size of a station's dot, as a share of the size it has close up. */
const SIZES: Array<[zoom: number, scale: number]> = [[6, 0.27], [8, 0.34], [10, 0.45], [12, 0.62], [14, 0.88], [15, 1]];

/** From far away thousands of full-size dots would cover the map and each other, so they shrink with it. */
export function dotScale(zoom: number): number {
  const next = SIZES.findIndex(([z]) => zoom <= z);
  if (next === -1) return 1;
  if (next === 0) return SIZES[0][1];
  const [z0, s0] = SIZES[next - 1], [z1, s1] = SIZES[next];
  return s0 + ((zoom - z0) / (z1 - z0)) * (s1 - s0);
}
