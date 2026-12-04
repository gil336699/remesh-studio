// What the Scaffold tab and the status line say after a Woven build.

const fmt = (n: number, digits = 0) => n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })

/** What a Woven build says about its two nets: where they touch and what parts them, or how close they come when that
 * is close enough to fuse in a print (two lines of a 0.4 mm nozzle are about 0.8 mm; pipes under 0.3 mm apart fuse). */
export function wovenAdvice(st: { touching?: number; closest?: number; wall?: number }): string {
  if (st.touching) return ` The pale and green pipes touch in ${fmt(st.touching)} ${st.touching === 1 ? 'place' : 'places'}: ${st.wall ? 'where the wall is thinner than the weave, a smaller Weave depth keeps them inside it; elsewhere thinner struts or larger cells keep them apart' : 'thinner struts or larger cells keep them apart'}.`
  if (st.closest !== undefined && st.closest < 0.3) return ` The pale and green pipes pass ${fmt(Math.max(0, st.closest), 2)} mm apart at the closest: printed, they may fuse there. Thinner struts or larger cells part them more.`
  return ''
}

/** How many pieces a build makes and whether they all stand on the bed, so a maker knows before slicing (1.6). Where
 * the two woven nets touch, they print joined there, so it doesn't call them separate pieces. */
export function piecesLine(st: { pieces?: number[]; floating?: number; touching?: number }, woven: boolean): string {
  const p = st.pieces
  if (!p) return ''
  const off = st.floating ? ` ${fmt(st.floating)} of them ${st.floating === 1 ? 'doesn’t' : 'don’t'} reach the bed, so ${st.floating === 1 ? 'it needs' : 'they need'} supports.` : ''
  if (woven && p.length === 2) {
    const joined = st.touching ? ' Where they touch, the pale and green pipes print joined.' : ''
    if (p[0] === 1 && p[1] === 1 && !st.floating) return st.touching ? `${joined} Both stand on the bed.` : ' The pale and green pipes are one piece each, and both stand on the bed.'
    return ` The pale pipes are ${fmt(p[0])} ${p[0] === 1 ? 'piece' : 'pieces'} and the green ${fmt(p[1])}.${off}${joined}`
  }
  const n = p.reduce((a, b) => a + b, 0)
  if (n === 1 && !st.floating) return ' One piece, standing on the bed.'
  return ` ${fmt(n)} ${n === 1 ? 'piece' : 'pieces'}.${off}`
}
