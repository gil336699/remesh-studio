// The Gap view's scale, in mm: clay at 0, light red at the 0.05 mm print tolerance, deep red at 0.2 mm and beyond. One hue
// getting darker, so it reads in grayscale too. The view and its legend draw the same stops.
export const GAP_TOLERANCE = 0.05
export const GAP_STOPS: [number, string][] = [[0, '#e4e0da'], [GAP_TOLERANCE, '#f0a194'], [0.2, '#9a1b11']]
