// How many triangles a remesh will make, before it runs, and the size that makes a given count. An even mesh at the
// engine's aim a (¾ of the Triangle size) has about area / (a² · √3/4) triangles; the engine adds more along sharp
// lines and rims, about one per aim of their length. Fitted on seven models (Gil's five, the sample vase and the test
// prism) at three sizes each, with Sharp edges on: estimate = 1.13 × the area term + the line term, within 15 % of the
// real count in all 21 runs (most within 8 %; the compost box, with its many small CAD faces, the farthest at −15 %).
// With Sharp edges off there is no line term but the rims, and the area factor that fits is 0.88–1.21 (1.07 on
// average), so that estimate is rougher. Kept faces aren't estimated here: the page counts them after splitting.
// The engine's aim as a share of the Triangle size: remesh.ts's AIM_SHARE (a test keeps them equal). Kept here so
// the page can estimate without loading the remesh engine.
export const AIM_SHARE = 0.75

export const AREA_FACTOR = 1.13
export const AREA_FACTOR_NO_SHARP = 1.07
const EQUILATERAL = Math.sqrt(3) / 4

export function estimateTriangles(area: number, lineLength: number, size: number, sharp = true): number {
  const a = AIM_SHARE * size
  if (!(a > 0)) return 0
  return (sharp ? AREA_FACTOR : AREA_FACTOR_NO_SHARP) * area / (a * a * EQUILATERAL) + lineLength / a
}

// The Triangle size whose estimate is the count: the root of a quadratic in 1/size.
export function sizeForTriangles(area: number, lineLength: number, count: number, sharp = true): number {
  const A = (sharp ? AREA_FACTOR : AREA_FACTOR_NO_SHARP) * area / (AIM_SHARE * AIM_SHARE * EQUILATERAL), B = lineLength / AIM_SHARE
  if (!(count > 0) || !(A > 0)) return NaN
  const u = (-B + Math.sqrt(B * B + 4 * A * count)) / (2 * A)
  return 1 / u
}
