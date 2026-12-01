// The Gap view's scale, in mm: clay up to half the 0.05 mm print tolerance, so a good mesh reads as clay, light red at the
// tolerance, deep red at 0.2 mm and beyond. One hue getting darker, so it reads in grayscale too. The view and its legend
// draw the same stops.
export const GAP_TOLERANCE = 0.05
export const GAP_STOPS: [number, string][] = [[0, '#e4e0da'], [GAP_TOLERANCE / 2, '#e4e0da'], [GAP_TOLERANCE, '#f0a194'], [0.2, '#9a1b11']]
