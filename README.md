# Remesh Studio

Remesh Studio is a browser app that prepares meshes for whatever comes next: 3D printing, CAD, simulation, cell and lattice patterns, other 3D apps, or growing in [Growth Studio](https://gil336699.github.io/growth-studio/). Open an STL, OBJ or STEP file, and it cleans the mesh, then rebuilds the triangles at a size you choose in millimetres: evenly, graded (smaller where the surface bends), or stretched along one direction. Sharp edges and open rims stay where they were designed, and a check flags any triangle that reaches across a thin wall. Build a **scaffold** of smooth pipes round the remesh's cells, with Vessel Studio 3D's MultiPipe, modelled on Rhino's: pipes along the cell walls, the cells woven over and under the triangles, or a 3D Voronoi foam filling a solid. Export STL, OBJ or the cells, or send it straight to Growth Studio. Every step is recorded as a recipe you can run again when the CAD file changes.

**Use it online:** https://gil336699.github.io/remesh-studio/

![Remesh Studio demo: Open file brings in Gil's vase base, a raw CAD export of 4,701 long, thin triangles. Quality shows 49 % of them orange as thin. Space remeshes it in 1.2 s into 6,299 even triangles, 0 % thin, with its rim and both sharp loops kept. Cells shows each point's cell as an even, Voronoi-like pattern. Section cuts the vase through the middle and draws the wall at real size with a 10 mm bar. In the Send tab, Send to Growth Studio opens the remeshed vase in Growth Studio, ready to grow.](docs/demo.gif)

The demo plays at the app's real speed. [Watch it in HD (MP4)](docs/demo.mp4).

Everything runs in your browser. Files you open stay on your computer.

## Run

Requirements: Node.js 22 or newer and a current desktop browser with WebGL.

```bash
npm install
npm run dev
```

To build static files you can host anywhere, run `npm run build`; the site is written to `dist/`. The remesh engine is already built (`src/engine/remesh.wasm`). To rebuild it you also need Emscripten: `npm run wasm`.

## Publish

Each push to `main` builds the app and publishes it to GitHub Pages through `.github/workflows/pages.yml`. The build uses relative paths, so `dist/` also works in a subfolder or on another host.

## Layout

The 3D view fills the window, and the controls float above it on glass, as in Growth Studio. The look follows the system's light or dark appearance, and its Reduce transparency and Increase contrast settings.

- **Top left.** The app name, and **?** for shortcuts, the quick start and credits.
- **Left panel.** The model card: its size, the **Units** an STL or OBJ is read in (mm, cm, m or inch; the file is scaled to mm and cleaned again; a STEP file says it is in mm), and badges for what Clean found, with the full sentence in their tooltip. **Open file** (STL, OBJ or STEP) and **Sample**. Under them the **Recipe**: the steps recorded so far, **Run recipe** and **Save recipe**, with a dot while it has unsaved steps. Then four steps as tabs: **Edit** (pick faces, delete them, open the top, keep faces as they are, paint sizes, undo), **Remesh**, **Scaffold** (pipes round curves from the mesh, and their exports) and **Export** (STL, OBJ, cells, and Send to Growth Studio).
- **Top of the 3D view.** **Shaded**, **Triangles**, **Quality**, **Cells** and **Gap** views; **Original** shows the model as opened; **Compare** splits the view, the model as opened on the left and the remesh on the right, with a divider you drag (or move with the arrow keys) and one camera for both; **Section** cuts the model across, with a slider for where, and draws the cut at real size with a 10 mm bar, flagged spots in red; **Frame** turns the view back.
- **Bottom.** **Remesh** (Space), its progress and **Stop**, and the status. After a remesh, a row of next steps: **Select flagged** (when there are flags), **Export** (STL, OBJ or cells) and **Send to Growth Studio**.
- **Right panel.** **Mesh**: the numbers before and after, and a chart of the smallest angle in each triangle. **Growth Studio**: the split length, the range Growth Studio allows for this model, and the triangle count against the 30,000 where Growth Studio slows down.

On tablets the 3D view sits on top with the panels below; on phones everything is in one column.

## Help in the app

- Hover any control, or reach it with Tab, to see what it does, with its shortcut. Unavailable controls say why.
- Terms with a dotted underline explain themselves on hover.
- A three-step quick start shows on the first visit; reopen it from **?**.

## Workflow

1. **Open** an STL (binary or ASCII), OBJ or STEP file. STL and OBJ have no units, so their numbers are read as millimetres; STEP is converted to millimetres. Each triangle of a STEP file remembers its CAD face. Drop a file on the window, or try the sample.
2. **Clean** runs by itself: corners that repeat are welded; hairline gaps narrower than 0.05 mm are closed; closed bodies that touch along an edge are separated; faces are turned to agree, and outward on a closed shape. The model card says what it did.
3. **Edit**, if needed. **Brush** paints faces under the pointer (`[` and `]` size it); **Flat area** picks every face in one flat region; **CAD face** (STEP files) picks a whole face as designed in CAD; **Grow**, **Shrink**, **Invert** and **Clear** change the selection. **Delete** removes the selected faces, and **Open the top** removes the highest flat area facing up, which opens a closed CAD pot or cup. **Keep as it is** marks faces whose surface the remesh will leave exactly as it is (purple): their edges longer than the Triangle size are split along themselves first, so the triangles beside them can be even; **Stop keeping** unmarks them. **Finer** and **Coarser** paint the selected faces half or twice the size for a Graded remesh (teal and gold; press again for a quarter or four times), and **Reset size** clears them. Every edit can be undone, up to 50 steps.
4. **Remesh** at a **Triangle size** in mm, keeping **Sharp edges** (bending more than 30° by default) and **Rim corners**: **Even** (one size everywhere), **Graded** (smaller where the surface bends) or **Stretched** (longer along one direction).
5. **Check** the result: thin triangles show light orange in Quality, flagged triangles dark red, and the right panel gives the numbers. The **Gap** view colours each triangle by how far it sits from the model before the remesh (edits included), light red at 0.05 mm and deep red from 0.2 mm, and reads the gap under the pointer. The Check card gives the model's thinnest wall. **Select flagged** picks the model's faces under the flagged triangles, one ring wider, to keep or delete.
6. **Save the recipe** (⌘S) as a `.remesh.json` file. When the CAD file changes, open the new version and choose **Run recipe**: the same steps run again from the file as opened. Picks are stored as rules, so they are found again in a changed file: a CAD face by its shape (its centre within 2 % of the model's size, its area within 5 %, flat or curved as before, and a flat face turned the same way within 5°), a flat area by a point on it and its direction, Open the top by the rule itself. A brush pick is stored as faces and works only on the same file; on a changed file the run stops there and says "pick again", you brush it by hand, and **Run the rest** carries on. A run is one step for Undo, which goes back to before it; Stop ends a run, leaving the model as it was before.
7. **Export**. **Export STL** or **Export OBJ** writes the mesh at real size in mm, for a slicer, CAD or another app; **Export cells (OBJ)** writes the cells. **Send to Growth Studio** opens the mesh in [Growth Studio](https://gil336699.github.io/growth-studio/) 0.19.0 or later without a file: in a Growth Studio tab already open, which asks first if it has unsaved work, or in a new tab. A remeshed mesh goes with its split length, so Growth Studio sets Remesh edge length to it on an open surface and doesn't rebuild its flat areas: the sample vase at 4 mm opens with 6,104 triangles, and Growth Studio splits 1 edge and flips 2. The OBJ's first line names the split length, so Growth Studio opens an exported OBJ the same way through Upload STL or OBJ.

Sending needs both apps at the same address, the same origin (https://gil336699.github.io): the mesh waits in the browser's storage (IndexedDB) until Growth Studio reads it and deletes it, and records older than a day are removed. If the browser blocks the new tab, the status says so; export OBJ instead.

The app asks before opening another model would discard a remesh you haven't exported.

## Scaffold

The **Scaffold** tab builds smooth, round pipes along curves taken from the mesh, for a lattice to print or bring into CAD. The pipes are made by Vessel Studio 3D's MultiPipe, which builds them the way Rhino's MultiPipe (the Grasshopper component) does: an all-quad SubD net round the curves, smoothed into closed pipes, joined softly where they meet. It is not Rhino's code, so results are close to Rhino's but not identical. It is used from Vessel Studio 3D's repository as a git submodule, pinned to a release (1.21.1); an update there comes here when the pin is moved (see Development). Only these smooth pipes are made, no voxel tubes.

| Scaffold type | What the pipes follow |
| --- | --- |
| Cells | The walls of the remesh's cells, as the Cells view shows them (each point's polygon through the centres of its triangles: Voronoi-like, not exact Voronoi cells), kept along rims and sharp edges: a honeycomb-like lattice over the surface. The Triangle size sets the cells' size. |
| Woven | Two nets woven over and under: the triangles' edges (pale) and the walls of their centroid cells (green), inspired by a Delaunay–Voronoi interweave made in Blender's Geometry Nodes. Each inner edge crosses one wall: a seeded coin lifts one strand along the surface's normal by the **Weave depth** (a share of the mean edge, 40 % to start) and sinks the other as far, so they pass twice the depth apart, and the pipes' smooth surface rounds each crossing. Each crossing is chosen on its own, not alternating, so the nets hold together over most of a weave but can lift apart in places. At rims and sharp edges, where the surface turns too sharply to part two strands, nothing crosses: the cells stop there, as in Cells. After a build the status says if the two nets' pipes touch anywhere. |
| Inside | A closed model only: a 3D foam of cells filling it, like spongy bone. Seeds are scattered through it (**Cells**, **Even** or **Random**), and the struts run along the edges of their 3D Voronoi cells (four meet at a cell's corner; more where short edges are joined). The struts stop the **Edge clearance** inside the skin, round ends and all, and pieces left loose are dropped. The lattice is a body of its own, not joined to the model's walls: to print it inside a shell, combine the two in CAD or your slicer. |

**Cells from** (Cells and Woven): **Remesh's cells**, or **Own shape**: cells of their own, **Even** or **Stretched** (a **Size across**, a direction X, Y or Z **Turned toward** the next axis, shown by the blue arrow, and a **Stretch** of 1.5 to 6×), from a remesh of the model made only for them when you build (kept faces stay as they are in it too). The remesh you export, its recipe step and its size stay as they were, so you can stretch the cells and keep the triangles even: on the sample vase remeshed evenly at 4 mm (6,104 triangles), cells of their own at 5.1 mm across, stretched 3× up Z, come from 2,052 stretched triangles.

**Joint thickness**, **Strut thickness** and **End thickness** are the pipes' widths where three or more curves meet, along the struts and at open ends; along a strut the width eases from its ends' to the strut's within twice the larger, or a third of the strut where that is shorter. Below 0.8 mm the tab says it is too fine for a 0.4 mm nozzle. The thicknesses follow the cells (struts a fifth of the cells' size thick, a weave's 12 %, an Inside foam's 14 %, joints a fifth thicker) until you set one yourself; **Fit to the cells** sets them again.

**Build scaffold** (the button at the bottom, the tab's own, or Space) shows the pipes, smoothed once or twice, with the model faint behind them; a change to a setting or the mesh fades them until you build again. Before MultiPipe runs, the curves are tidied: points closer than the pipes are thin are joined, an open end that comes within two pipes' widths of another point joins it, two struts leaving a joint less than 25° apart are split into a Y (or the stub dropped), and hairpins sharper than 45° go. These were the cases where MultiPipe built a spike; from Vessel Studio 3D 1.21.1 MultiPipe keeps a joint's points within 6 times its radius on its own, and the tidying stays as a second guard. A scaffold of more than 750,000 quads (6 million triangles) is refused before it is built, with what to change.

Exports, from the bottom bar's **Export scaffold**, or the Export tab: **STL** (both nets in one mesh, each closed; smoothed twice, or once when twice would pass 6 million triangles), **OBJ** (each net its own object) and **STEP** (each quad of the net a bicubic B-spline face, exact on regular quads and a close fit next to star points; each closed piece a solid; a weave makes two solids that pass over and under each other). The tab gives each file's size before you export; a STEP of more than 200,000 faces (about 310 MB) is refused, as CAD apps take minutes over it. Pipes of one net can pass through each other at their joints, as MultiPipe's do; slicers join them.

On the sample vase remeshed at 7.1 mm (1,978 triangles): Cells makes 3,149 struts round 2,087 joints in 0.2 s, an STL of 1,971,584 triangles (closed, about 99 MB) and a STEP of 1 closed solid of 61,612 faces (about 95 MB). Woven makes 5,765 struts with 2,894 crossings in 1.2 s, its pipes touching nowhere; its STL is 2,334,272 triangles smoothed once (about 117 MB), and its STEP would be 291,784 faces, so it is refused: weave at a larger Triangle size for a STEP. Inside fills a 50 × 35 × 25 mm box with 959 struts round 416 joints from 150 cells in 0.4 s, every point of its pipes inside the box.

## Remesh settings

| Setting | Effect |
| --- | --- |
| Triangle size | The longest edge you want: drag the slider or type it in mm. The slider runs from the size that makes about a million triangles (0.32 mm on the sample vase) to half the model's radius (32 mm), in even ratio steps; the hint says when a size is outside the range Growth Studio splits at, without limiting it. **Count** switches the field to a number of triangles and works the size out from it. Under the slider, an estimate of the triangles the remesh will make and the STL's size: about 1.13 times the surface area over the area of one triangle at the engine's aim, plus one per aim along the sharp lines and rims, which landed within 15 % of the real count on all 21 test remeshes of seven models, Gil's five, the sample vase and the test prism, at three sizes each (most within 8 %; fitted on those same runs, so on new models expect up to about 17 %). With Sharp edges off it is rougher (the factor that fits ranges 0.88–1.21), and it says so; kept faces are counted exactly after their split. Sent to Growth Studio, it is also the length at which Growth Studio splits an edge as it grows. The engine aims at ¾ of it, because it splits any edge longer than 4/3 of its aim, so few edges come out longer (the longest, up to a third over the size in the table below, where points meet fixed lines), and Growth Studio has almost nothing to split again: 0.1 % of edges on Gil's vase base, against 19 % if both used the same length. Growth Studio allows 0.05 to 0.25 of the model's radius; its panel on the right gives that range and the 30,000 triangles where it slows. |
| Sharp edges, Bending more than | Edges that bend more than the angle stay as lines of edges. Points slide only along them; where lines meet, and where one line kinks, points are fixed. 10° to 60°, 30° by default, as in Growth Studio. |
| Rim corners | Rim points always stay on the rim, on or off: the remesh only adds or removes points along it. With this on, points where the rim turns by more than the sharp-edge angle are fixed too, so the remesh can't cut a corner off. |
| Split long triangles first | Off by default. Before the remesh, every edge longer than 4 times the Triangle size is split at its midpoint, longest first, with the faces on both sides, unless the midpoint would land within a fifth of the size of a far corner. The surface doesn't move. CAD exports of revolved shapes come as long vertical slivers (105 mm on Gil's flower pot), and below a few millimetres pmp's splitting runs away on them; with these splits the pot remeshes at 3.5 mm (54,378 triangles) and 3.0 mm (69,938). It turns on by itself when a remesh runs away, and the remesh runs again. It also skips a face with almost no height across the edge. It stays off by default because on the compost box, with its many small CAD faces, more triangles cross with it (74 against 26) and it takes longer.
| CAD face borders | STEP files only, off by default. Borders between CAD faces stay as lines of edges, even where they bend less than the sharp-edge angle. On Gil's three STEP files they kept nothing the 30° angle missed and added thin triangles where smooth faces meet (490 on the pony beads, against 0 with them off), so turn them on only for a seam you need kept. |
| Even | One size everywhere, what Growth Studio grows best from. The default. |
| Graded | Smaller triangles where the surface bends, between a **Smallest size** and the **Largest size** (the size field), so most stay within **Follow curves within** (0.05 mm by default) of the curve, as far as the Smallest size allows. pmp's adaptive remesh works out each point's curvature and the edge of an equilateral triangle whose corners lie on a sphere of that radius with its middle that far inside. pmp lets edges run a third longer than they ask, so it is a target, not a limit: on a test tube with a 4 mm round, 95 % of triangles were within 0.054 mm at 0.05 mm, and the worst, where the round meets a flat, 0.113 mm; where the Smallest size holds the triangles back, more (3.3 times on the same tube with a 2 mm Smallest size). Details finer than the triangles aren't followed. Painted Finer and Coarser faces scale the size there; Coarser works only where the surface bends, since flat areas are already at the largest. The hint gives the range of counts, from all at the largest size to all at the smallest. Growth Studio gets the largest size as its split length. |
| Stretched | Triangles up to **Stretch** times (1.5 to 6) longer along **X**, **Y** or **Z**, **Turned toward** the next axis by an angle, at the **Size across** the direction; a blue arrow in the view shows the direction. The model is squeezed along it, remeshed evenly and stretched back. Faces the direction runs along get the full stretch; faces facing it stay even, and slanted faces get less: on a capped tube stretched 3 times along Z, the walls' triangles came out 3.27 times longer than across (the even mesh's own 1.09, times 3) and the caps' 0.99; on a 63° cone wall, about 2.3. Sharp edges, kinks and rim corners are found before the squeeze, since squeezing changes the angles between faces, and the result shows the sharp edges the engine kept. A stretched equilateral triangle's smallest angle is 32° at 2×, 22° at 3× and 16–23° at 4×, so stretched triangles count as thin (under 20°) only from about 3×; they are judged squeezed back, where they are even. The estimate, from the squeezed area, landed within 5 % on four of five models (the sample vase and three of Gil's files) and up to 21 % over on the yoga hanger. Mainly for cells and patterns: Growth Studio splits the long edges at once and grows evenly from there. |

## Shortcuts

| Key | Action |
| --- | --- |
| Space | Remesh, or Stop while it runs |
| O, B, F, C | Orbit, Brush, Flat area, CAD face |
| T | Open the top |
| Delete | Delete the selected faces |
| [ and ] | Brush size |
| ⌘Z, ⇧⌘Z | Undo, redo an edit |
| ⌘S | Save the recipe |
| V | Next view: Shaded, Triangles, Quality, Cells, Gap |
| G | Original on or off |
| ? | Shortcuts |
| Esc | Back to Orbit, or close a dialog |

## How it works

The remesh is pmp-library's even remesh (Botsch and Kobbelt 2004), compiled to WebAssembly and run in a background worker. Each of its ten passes splits long edges, collapses short ones, flips edges toward six per point, and smooths the points along the surface, then puts every point back onto the original surface.

That last step takes the nearest place on the original in a straight line. On a wall thinner than the triangles, the nearest place can be the wall's other face, and triangles then bridge the wall: on Gil's flower pot, designed with a 1.2 mm wall (1.00 mm at its thinnest), 2,156 triangles ended up more than 0.3 mm off the surface at a 4 mm aim. Remesh Studio patches pmp to prefer the nearest face that points the same way (within 90°), when it is at most half the aim farther than the nearest face of all; otherwise the point still goes to the nearest face, so a point never jumps far. With the patch, 18 were left more than 0.3 mm off on that pot at the 4 mm aim (measured in the spike, natively), all at its saucer's 1–2 mm steps, which are finer than the triangles. After every remesh a check flags such triangles: those facing away from the original face nearest them, or whose centre sits farther from the original than 0.3 mm or 5 % of the Triangle size, whichever is larger. That check is stricter than the 0.3 mm count: on the pot at 5.3 mm it flags 197 triangles (175 facing away, 24 too far, 2 both). It also flags triangles that pass through another one they share no point with, found with a grid and an edge-through-triangle test: Growth Studio won't grow a surface that crosses itself unless you choose Grow anyway. On the pot that adds 58 more, 255 flagged in all, 87 of them crossing, all at the saucer.

STEP files are read by occt-import-js (OpenCascade compiled to WebAssembly) in a worker of its own, loaded only when a STEP file is opened and ended once it has read it. OpenCascade meshes each face to stay within 0.1 % of the model's size (the mean of its bounding box's three sides) of the true surface, aiming at facets that turn no more than 14° each, well under the 30° sharp-edge angle. Each CAD face arrives with its own copies of its border points, so they are welded; after Clean each triangle takes the CAD face of the original triangle under its centre.

Before a remesh with kept faces, every edge longer than the Triangle size that touches a kept face's point is split at its midpoint, the model's longest edges first, together with the faces on both sides, until none is longer. A midpoint lies on its edge, so the kept surface doesn't move at all; only its triangles get smaller. CAD needles (a corner under 10°) are left unsplit, since splitting one along its length only makes more needles. Without the splits, the engine, which locks every edge that touches a kept point, left the walls beside a kept CAD bottom barely remeshed: edges up to 45 mm on the 40 mm test prism. The check leaves out triangles whose corners are all kept, since they are the original surface. Kept faces have their points locked, with their edges. When the remesh splits an edge next to a kept face, the new edge to the kept point is locked too; without that, kept faces beside long CAD triangles made the remesh add points without end (on Gil's flower pot it passed 68,000 points and kept going). Corners of sharp lines and rims, and kinks in a sharp line, are locked without their edges, so the edges beside them still split. (0.2.0 locked those too, and left edges up to 10 mm beside the corners of a 40 mm box at a 4 mm size.) As a safety net, a remesh is stopped with a message if it ends a pass with more than 3 times the points an even mesh would need, plus twice the points it started with (and at least 50,000), or passes 8 times that while splitting. Healthy remeshes stay under 1.7 times after every pass (most near 1.2); the pot at 3.5 mm jumped to 4.3 times at its third pass. The count is taken after each pass because splitting a CAD file's long slivers makes far more points before the short edges are collapsed again: on the compost box, over 6 times the final count.

**Cells.** Each point gets a cell: the polygon through the centres of its triangles, in order around it: the dual mesh through the triangles' centres (centroids), as pmp's `dual()` builds it. After an even remesh the cells look like an even Voronoi pattern; after a graded one they grade with the triangles, and after a stretched one they are long along the direction. A point on a rim closes its cell along the rim, through the midpoints of its two rim edges and the point itself, so the outline is kept; a point on a sharp edge gets one cell on each side (one per side where sharp lines meet), so cells stop at the edge. Neighbouring cells share their walls, so the cells tile the surface. They are our own code, since pmp's `dual()` failed on the open vase base and has no rim handling. On Gil's vase base at 4 mm: 3,349 cells, the walls along the rim add up to its 282.7 mm, and every other wall is shared by two cells; on the flower pot at 5.3 mm, 13,862 cells and no open wall. The Cells view draws them in about 60 ms.

**Graded** is pmp-library's adaptive remesh (Dunyach and others 2013): the same splits, collapses, flips and smoothing as the even remesh, with a target edge per point from its largest curvature, h = √(6er − 3e²) for error e and curve radius r (an equilateral triangle on a sphere of radius r whose middle sits e inside it), held between the smallest and largest size. It is worked out once on the model before the remesh and carried to new points from the triangle they land on, skipping sharp edges and rims. The 1.1 caps and progress apply to it, with the cap set for its smallest size. Painted sizes reach the engine as a factor per point (2 to the mean level of its faces), multiplied into the size from the curvature, which is then held between the smallest and largest again. Measured on Gil's files at 0.05 mm with the smallest a third of the size, gaps by the Gap view: the yoga hanger went from 152 flagged and 0.83 mm farthest to 2 flagged and 0.14 mm, at a cost of 44,560 triangles against 5,114; the vase base, flower pot, PonyBeads and prism came out as even, with the pot keeping its 0.66 mm gap at the saucer's steps, which are finer than the triangles; the compost box went from 1.86 to 1.74 mm but crosses more (76 against 26). Two variants were measured and dropped: splitting long edges first (171 s and 150 crossing on the compost box) and an even remesh first (it keeps the even mesh's misses).

**Stretched**: for a direction d and stretch k, every point moves to p − (1 − 1/k)(p · d) d, the squeezed model is remeshed evenly at the size, and the result moves back by p + (k − 1)(p · d) d. The squeeze is a linear map, so this is exactly an even remesh in one constant metric (I − (1 − 1/k²) d dᵀ): exact for one fixed direction. How much a triangle stretches on the surface depends on how its face lies to d, as the table says. A direction that turns with the surface, such as a helix, needs a field of directions, which only a remesher like MMG supports, so it isn't offered.

**Gap** measures each new triangle at its centre, its three edge midpoints and its corners (7 points, so a ridge finer than that can slip between them) against the model before the remesh, with the same face grid as the check, and takes the most; the panel's Farthest apart uses the same (0.073 mm on the sample vase at 4 mm, where 1.1 measured 0.049 mm at the centres only). Tested against a 16-sided cylinder inside a 512-sided one, whose gap is the sagitta R(1 − cos(π/16)): within 5 %.

Stop ends the worker and starts a new one with the mesh as it was. The same file and settings always give the same mesh.

## Known limits

Measured in the Code tab's browser (Chromium) on an M1 Max, 30 November 2026:

| Model | Triangle size | Before | After | Time |
| --- | --- | --- | --- | --- |
| Sample vase (built in) | 4.0 mm | 1,368 triangles, 16 % thin | 6,104 triangles, 0 % thin | 0.2 s |
| Gil's vase base, raw CAD export, 90 mm, open | 4.0 mm | 4,701 triangles, edges 1.1–54 mm, 49 % thin | 6,299 triangles, edges 1.7–4.6 mm, 0 % thin; rim and both sharp loops kept; farthest apart 0.04 mm | 1.2 s |
| Gil's flower pot, closed, 120 mm, 1.2 mm wall | 5.3 mm | 6,882 triangles, 36 % thin | 21,914 triangles, 3 % thin; 255 flagged at the saucer's steps, 87 of them crossing | 6.4 s |
| The same pot after Open the top (196 faces, 9.03 cm²) | 5.3 mm | 6,686 triangles, 2 rims | 21,718 triangles, 3 % thin, 255 flagged (87 crossing) | 6.3 s |
| Then Select flagged and Keep as it is (248 faces) | 5.3 mm | 6,686 triangles | 20,634 triangles, 7 % thin, 70 flagged, 63 of them crossing; kept surface exactly as it was | 6.6 s |
| Test prism (prism-a.step), 40 × 30 × 20 mm, top kept with CAD face | 1.7 mm | 16 triangles, edges 20–45 mm | 10,038 triangles, edges 0.6–1.9 mm, 0 % thin (0.4: 2,240 triangles, edges up to 45 mm) | 4.3 s |
| Gil's PonyBeads_5x.step, 45 mm, 10 CAD faces (read in 0.3 s) | 1.4 mm | 9,596 triangles, 35 % thin | 18,052 triangles, edges 0.6–1.5 mm, 0 % thin; farthest apart 0.12 mm | 3.3 s |
| Gil's Compost_box.step, 180 mm, 171 CAD faces in 2 bodies (0.4 s) | 9.6 mm | 3,492 triangles, edges up to 237 mm, 48 % thin | 20,626 triangles, 13 % thin, 728 flagged (26 crossing): 130 of its CAD faces are smaller than one triangle | 5.4 s |
| Gil's YogaMatHanger_v3.step, 152 mm, 56 CAD faces (0.2 s) | 5.7 mm | 1,748 triangles, 48 % thin | 5,114 triangles, edges 0.7–7.6 mm, 2 % thin, 152 flagged | 1.2 s |

- Details finer than the Triangle size, such as the pot's 1–2 mm saucer steps, are flagged but not fixed. **Keep as it is** leaves such parts exactly as they were; on the pot it takes the flagged triangles from 255 to 70. Kept CAD needles keep their long edges (up to 41 mm on the pot), so the triangles beside them stay long too, and a remesh with kept faces takes longer, since the engine projects onto the finer kept surface (4.3 s on the test prism against 0.2 s without). The crossings it doesn't clear: 63 are left, and 55 after two more rounds, since remeshed triangles beside the saucer's steps pass through the kept faces. A smaller size doesn't help either (72 crossing at 4 mm, 53 at 6 mm), so a pot like this grows in Growth Studio only with Grow anyway.
- Below about 4 mm, the pot's long, thin CAD triangles make pmp's splitting run away. The remesh stops itself at its third pass, then splits the long triangles and runs again, which works: at 3.5 mm it takes about 40 s the first time (the run that ran away included). With **Split long triangles first** already on, about 10 s.
- The STEP reader is 7.6 MB, loaded the first time a STEP file is opened; after that the browser keeps it.
- A model with details smaller than the triangles, such as the compost box's small CAD faces, keeps many flagged and thin triangles. A smaller Triangle size does better; Graded does worse there (76 crossing against 26), since its many small CAD faces read as tight bends.
- Stretched brings anything stacked along the direction k times closer while squeezed. The flower pot's 1–2 mm saucer steps squeezed 4 times along Z are 0.3–0.5 mm apart, and the remesh crosses them: 373 crossing against 87 even. The hint warns when the thinnest wall divided by the stretch is under the size.
- A stretch across a curve makes long facets that cut across it: a triangle k times longer sits about k² times farther from the curve (the pot stretched 3 times along X: 2.02 mm farthest, against 0.49 mm even). Check the Gap view.
- Graded and Stretched don't combine, and Stretched has one straight direction; a helix or other turning stretch needs MMG, in a later version.
- Cells are the dual through the triangles' centres, not exact Voronoi cells: their walls are not equidistant between points, and each wall runs straight from one triangle's centre to the next, cutting slightly off the surface where it bends. Exact cells (with geogram) come in a later version.
- Growth Studio before 0.19.0 opens STL only, and rebuilds exactly flat areas of 8 or more faces with its own grid, which redoes a remeshed flat bottom.
- A closed shape grows in Growth Studio with Brain folds, whose Fold size sets its own split length; the split length sent is not used there.
- Open files are limited to 200 MB. Large models take seconds: time grows with the number of new triangles.

## Development

```bash
git clone --recurse-submodules https://github.com/gil336699/remesh-studio.git
git submodule update --remote vendor/vessel-studio-3d   # moves the pin to Vessel Studio 3D's latest MultiPipe; then npm test
npm run lint
npm test
npm run build
npm run wasm   # rebuilds src/engine/remesh.wasm; needs Emscripten
```

Every GitHub release must carry the STEP reader's exact source, as LGPL-2.1 requires: download the occt-import-js 0.0.23 and OCCT V7_6_1 archives (`gh api repos/kovacsv/occt-import-js/tarball/0.0.23`, `gh api repos/Open-Cascade-SAS/OCCT/tarball/V7_6_1`) and attach both with `gh release upload`.

- `src/App.tsx`: the workspace and its state.
- `src/components/`: the 3D view, histogram, tabs, tooltip layer and dialogs.
- `src/mesh/`: the engine, free of React: reading files (`read.ts`, `step.ts`), Clean (`clean.ts`, with Growth Studio's `meshCheck.ts`), CAD faces (`cad.ts`), editing (`edit.ts`), recipes (`recipe.ts`), the remesh binding (`remesh.ts`), numbers and checks (`quality.ts`), exports (`export.ts`) and the sample shapes (`samples.ts`).
- `src/lib/`: the handoff to Growth Studio (`handoff.ts`, the same file as in Growth Studio, and `send.ts`).
- `src/worker/`: the mesh worker, its state (`session.ts`, tested without a worker) and messages, and the STEP worker.
- `src/scaffold/`: the Scaffold tab's curves (`nets.ts`: cells and the weave; `voronoi.ts` and `inside.ts`: the 3D lattice), the pipes (`tubes.ts`) and the build (`build.ts`).
- `vendor/vessel-studio-3d/`: Vessel Studio 3D, as a git submodule. Its `src/lib/subd.ts` (MultiPipe) and `step.ts` (NURBS STEP) build the scaffold's pipes, unchanged. After `git submodule update --remote`, run the tests: a reference test records the pipes MultiPipe builds round a 5-way joint and a small lattice, so a change in the engine shows; look at the scaffolds, update its numbers, and commit the new pin. A clone without `--recurse-submodules` stops at `npm run dev` or `build` and says to run `git submodule update --init`.
- `test-fixtures/`: STEP test models written by `make_prism_step.py`.
- `scripts/copy-vendor.mjs`: copies occt-import-js into `public/vendor/` before `dev` and `build`.
- `src/engine/`: the built WebAssembly engine. `engine/` holds its C++ wrapper (`remesh.cpp`), the patch to pmp-library (`pmp-remesh.patch`) and the build script.

## License

Remesh Studio is released under the [MIT License](LICENSE). It includes pmp-library (MIT) and Eigen (MPL-2.0, unmodified headers) in its engine, and three.js, React and the pmndrs libraries (MIT). STEP files are read by occt-import-js 0.0.23 and Open CASCADE Technology 7.6.1 (LGPL-2.1), served unmodified as separate files in `vendor/occt-import-js/` and loaded only for STEP; their exact source is attached to each [release](https://github.com/gil336699/remesh-studio/releases). The build writes `THIRD-PARTY-NOTICES.txt` beside the app, with the full licence text of every bundled npm package and pmp-library, and where Eigen's source is (MPL-2.0 asks no more for unmodified files); its hand-written part is [notices-header.txt](notices-header.txt).
