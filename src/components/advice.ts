// What the Scaffold tab and the status line say after a Woven build.

const fmt = (n: number, digits = 0) => n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })

/** What a Woven build says about its two nets: where they touch and what parts them, or how close they come when that
 * is close enough to fuse in a print (two lines of a 0.4 mm nozzle are about 0.8 mm; pipes under 0.3 mm apart fuse). */
export function wovenAdvice(st: { touching?: number; closest?: number; wall?: number }): string {
  if (st.touching) return ` The pale and green pipes touch in ${fmt(st.touching)} ${st.touching === 1 ? 'place' : 'places'}: ${st.wall ? 'where the wall is thinner than the weave, a smaller Weave depth keeps them inside it; elsewhere thinner struts or larger cells keep them apart' : 'thinner struts or larger cells keep them apart'}.`
  if (st.closest !== undefined && st.closest < 0.3) return ` The pale and green pipes pass ${fmt(Math.max(0, st.closest), 2)} mm apart at the closest: printed, they may fuse there. Thinner struts or larger cells part them more.`
  return ''
}

/** Solid faces (1.12): why Build scaffold is unavailable when every face is painted Solid. */
export const ALL_SOLID = 'Every face is painted Solid, so none is left for the cells: choose Stop solid on some in the Edit tab.'

/** Solid faces (1.12): what the plate is and how it joins the pipes, for the status after a build. Its area, not its
 * faces: the Edit tab counts the model's faces and the plate is made from the remesh's, so the counts differ. */
export function solidLine(st: { solid?: { area: number; thickness: number; onBed: boolean; ms?: number; subd?: boolean; why?: string } }): string {
  const p = st.solid
  if (!p) return ''
  const cm2 = (p.area / 100).toLocaleString('en-US', { maximumFractionDigits: p.area < 1000 ? 2 : 1 })
  const took = p.ms ? ` in ${fmt(p.ms / 1000, 1)} s` : '', bed = p.onBed ? ' and cut flat on the bed' : ''
  // 1.13: built into the pipes' SubD, or, where it can't be, fused on as 1.12 did, with the reason and the crease said.
  if (p.subd) return ` Solid faces: a ${fmt(p.thickness, 1)} mm plate of ${cm2} cm², built into the pipes’ smooth surface${took}${bed}.`
  const why = p.why ? ` (${p.why})` : ''
  return ` Solid faces: a ${fmt(p.thickness, 1)} mm plate of ${cm2} cm², fused with the pipes into one shell${took}${bed}.${p.subd === false ? ` It couldn’t be built into the pipes’ smooth surface${why}, so it meets them at a crease: flat solid faces with a ring of pipe all round them build in smoothly.` : ''}`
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

/** What a Self-supporting build did (1.7): arches made and joints eased, and whether any strut is still flatter than
 * the least angle, and where. Struts along rims and sharp edges keep the model's own line, flat or not. */
// o (1.10): whether the cells came from a remesh in Aligned rows, whether Arches and easing were on, and whether the
// red lines are in the view (not while the build is out of date); twisted (1.14): whether they came from a remesh with
// Twist, a look whose cells stay irregular.
export function steepLine(st: { steep?: { split: number; eased: number; left: number; kept: number; least: number; angle?: number; bridges?: number; checked?: boolean; rule?: { flat: number; flatEdge: number; lowest: number; unheld: number; long: number; climbs: number; longest: number } } }, asked: number, o: { aligned?: boolean; reshape?: boolean; shown?: boolean; twisted?: boolean } = {}): string {
  const s = st.steep
  if (!s) return ''
  // Checked only, or with arches and easing: as asked, or as the build recorded it.
  const reshape = o.reshape ?? !s.checked
  // The angle the build used: the slider may have moved since.
  const angle = s.angle ?? asked
  const did = [s.split ? `${fmt(s.split)} flat ${s.split === 1 ? 'strut' : 'struts'} turned into pointed arches` : '', s.eased ? `${fmt(s.eased)} ${s.eased === 1 ? 'joint' : 'joints'} eased` : '',
    s.bridges ? (!reshape ? `${fmt(s.bridges)} short flat ${s.bridges === 1 ? 'segment prints' : 'segments print'} as ${s.bridges === 1 ? 'a bridge' : 'bridges'}` : `${fmt(s.bridges)} short flat ${s.bridges === 1 ? 'strut' : 'struts'} left as ${s.bridges === 1 ? 'a bridge' : 'bridges'}`) : ''].filter(Boolean).join(', ')
  const r = s.rule
  if (r) {
    // 1.10: every segment MultiPipe is given, under the printable rule (scaffold/steep, printability).
    const bad = r.flat + r.flatEdge
    if (!bad) return ` Self-supporting: ${did ? `${did}; ` : ''}every segment climbs at ${fmt(angle)}° or more, or bridges between two joints held from below.`
    const why = [r.unheld ? `${fmt(r.unheld)} ${r.unheld === 1 ? 'run has an end' : 'runs have an end'} no steep strut holds up` : '',
      r.long ? `${fmt(r.long)} ${r.long === 1 ? 'is' : 'are'} held at both ends but longer than the longest bridge (up to ${fmt(r.longest, 1)} mm)` : '',
      r.climbs ? `${fmt(r.climbs)} ${r.climbs === 1 ? 'climbs' : 'climb'} too much to bridge` : ''].filter(Boolean).join('; ')
    const rims = r.flatEdge ? ` ${fmt(r.flatEdge)} of them run along rims and sharp edges, which keep the model’s line.` : ''
    const help = !r.flat ? ''
      : !reshape ? (o.aligned ? ' Where the surface is flatter than the angle, turns sharply into the bed, or turns too softly for its own row, no row climbs: Arches and easing can steepen these, but changes the cells.'
        : o.twisted ? ' Twist (Remesh tab) is a look: its cells stay irregular and leaning, so many of their walls lie flat. Aligned rows with Spiral lay leaning cells that climb at the angle; or turn on Arches and easing, which changes the cells.'
        : ' Aligned rows (Remesh tab) lay the triangles so the cells climb at the angle; or turn on Arches and easing, which changes the cells.')
      : o.aligned ? ' Where the surface leans, cells need to run up it: more stretch (Remesh tab) can help; smaller cells only add struts there.'
      : o.twisted ? ' Twist (Remesh tab) is a look: its cells stay irregular and leaning, so many of their walls lie flat. Aligned rows with Spiral lay leaning cells that climb; smaller cells only add struts there.'
      : ' Where the surface leans, cells need to run up it: Aligned rows or more stretch (Remesh tab) help; smaller cells only add struts there.'
    return ` Self-supporting: ${did ? `${did}, but ` : ''}${fmt(bad)} ${bad === 1 ? 'segment stays' : 'segments stay'} too flat to print without supports${o.shown === false ? '' : ' (red in the view)'}, the lowest ${fmt(r.lowest, 1)} mm up${why ? `: ${why}` : ''}.${rims}${help}`
  }
  const rims = s.kept ? ` Rims and sharp edges keep the model’s line (${fmt(s.kept)} ${s.kept === 1 ? 'strut' : 'struts'} there lie flatter).` : ''
  if (s.least >= angle - 0.05) return ` Self-supporting: ${did ? `${did}; ` : ''}no strut flatter than ${fmt(angle)}°.${rims}`
  const left = Math.max(1, s.left)
  return ` Self-supporting: ${did ? `${did}, but ` : ''}${fmt(left)} ${left === 1 ? 'strut stays' : 'struts stay'} flatter than ${fmt(angle)}°, the flattest at ${fmt(s.least, 1)}°: crowded by a rim or another joint, or on a surface flatter than the angle. Smaller cells help, or a lower Least angle if your printer manages it.${rims}`
}
