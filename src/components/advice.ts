// What the Scaffold tab and the status line say after a Woven build.

const fmt = (n: number, digits = 0) => n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })

/** What a Woven build says about its two nets: where they touch and what parts them, or how close they come when that
 * is close enough to fuse in a print (two lines of a 0.4 mm nozzle are about 0.8 mm; pipes under 0.3 mm apart fuse). */
export function wovenAdvice(st: { touching?: number; closest?: number; wall?: number }): string {
  if (st.touching) return ` The two nets’ pipes touch in ${fmt(st.touching)} ${st.touching === 1 ? 'place' : 'places'}: ${st.wall ? 'where the wall is thinner than the weave, a smaller Weave depth keeps them inside it; elsewhere thinner struts or larger cells keep them apart' : 'thinner struts or larger cells keep them apart'}.`
  if (st.closest !== undefined && st.closest < 0.3) return ` The two nets pass ${fmt(Math.max(0, st.closest), 2)} mm apart at the closest: printed, they may fuse there. Thinner struts or larger cells part them more.`
  return ''
}
