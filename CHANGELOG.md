# Changelog

## 1.16.0 2027-01-01

An experiment to try:

- **Tap a rhythm** (Remesh tab, at the bottom, under Experiments; round models such as cups and vases). Tap with Space, a finger or the mouse: a longer wait between two taps makes a taller band of triangles, and of cells in a scaffold, up to twice the shortest, repeating up the wall. The bands show on the model as you tap and are played back to you. Done remeshes, in Aligned rows; one Undo takes it back. Recipes keep the rhythm, and no microphone is used. Without it, every remesh is the same as before.

Fixed:

- A recipe that used Make solid after its remesh showed the model without the remesh, while Export saved the remesh. Now what is shown is what is saved, also after Run the rest.
- Undo after Run the rest said "Undone" but left the remesh that run had made. It takes it back now.
- When a part of the app can't load, because the connection is down or a newer version went live while the page was open, the app says so, and what to do. Before, a remesh failed with a line of code, and other requests could wait for ever. It tries again at the next click.
- After Stop in a remesh's last moments, the scaffold's export buttons stayed on, but failed. The app says to build the scaffold again.
- The Gap and Overhang keys no longer show while the view shows the scaffold's pipes, which have no such colours.
- By touch, the tabs, tools and view buttons are 44 points high; they were 40. So is More under a long status; it was 18.
- Words: painting Coarser on faces painted Finer said "coarser: 2 times smaller"; after looking, two hints said the triangles are smaller where the surface bends.

## 1.15.0 2026-12-29

An experiment to try:

- **Finer where you look** (Remesh tab, at the bottom, under Experiment). Give no command: turn the model, come closer and stay on the parts that matter. A ring marks where the app takes you to be looking, at the mouse, or in the middle of the view with touch and keys; no camera is used. Choose Done looking, and the triangles are smallest where you looked longest, about three times smaller than where you never looked. In all there are about as many as an even remesh at your size makes. A scaffold's cells follow them. One Undo takes it back, and a recipe keeps it. The app is as before if you never open it.

Fixed:

- Dropping a file on the window while a remesh ran mixed the two models: the running remesh landed on the new file, and Export saved it under the new file's name. Now the file isn't opened: the status says so, and to drop it again.
- Reloading or closing the page asks first while there are changes you haven't exported. Before, they were lost without a word.
- The browser's Back button closes Help, the Export menu or a question. Before, it left the app, and the work with it.
- After Stop in a remesh's last moments, faces painted with Make solid were forgotten: they still showed in slate, but the scaffold gave them cells. They now stay solid.
- On phones, the slider that moves the Section cut was cut off, with neither its handle nor its number in sight. It fits now.
- On phones and small windows, the Section drawing no longer covers the handle that moves Compare's split.
- A status too long for its lines ends in "…" and now has **More** to read the rest, such as a scaffold's advice on what doesn't print.
- By touch, Export, Send to Growth Studio, Units and the Triangle size are 44 points high; they were 28 or 32.
- Words that were wrong: the thinnest "wall" could be a gap, and says so; the Scaffold tab said it used the model while it used the remesh (with Original on); rim points slide along the rim; Growth Studio's steps slow down over 30,000 triangles, but don't take seconds; "Faces turned outward" for an inside-out solid; a size typed under 1 mm is shown in full; and a few hints about cells, edges and flagged faces.

## 1.14.5 2026-12-28

- The app opens in browsers that block its storage, for example with “block all cookies” on. Before, the page stayed blank. Opening, remeshing and exporting work as usual there. The quick start shows on each visit, since the app can’t remember that you closed it, and Send to Growth Studio, which hands the mesh over through that storage, says to use Export OBJ instead.

## 1.14.4 2026-12-28

- **The checks after a remesh are 10 to 60 times faster on most models, and their answers are the same to the last bit.** (On a model as small as the test prism, about 4 times.) They took most of the wait: on the flower pot at 5.3 mm, 7.4 of the 8.3 s from the click to the result. Now they take 0.14 s of 1.1 s. The checks are the triangles flagged as far from the original or facing away from it, the Gap view, the farthest distance back from the original, and the triangles that cross. The remesh itself is unchanged.
- Measured in the app (the production build, Google Chrome 159, M1 Max, 28 December 2026), three runs of each version, alternating; the middle one is given. The wait is from the click to the result. The file exported and every number in the panel were the same in all six runs of every model:

  | Model | Triangle size | Checks, 1.14.3 | 1.14.4 | Wait, 1.14.3 | 1.14.4 |
  | --- | --- | --- | --- | --- | --- |
  | Sample vase | 4 mm | 0.50 s | 0.03 s | 0.7 s | 0.2 s |
  | Test prism | 1.7 mm | 0.16 s | 0.04 s | 0.3 s | 0.2 s |
  | Test prism, top kept | 1.7 mm | 0.14 s | 0.04 s | 0.7 s | 0.6 s |
  | Vase base | 4 mm | 0.68 s | 0.04 s | 0.9 s | 0.3 s |
  | YogaMatHanger_v3 | 5.7 mm | 0.68 s | 0.03 s | 0.9 s | 0.2 s |
  | PonyBeads_5x | 1.4 mm | 1.4 s | 0.10 s | 1.9 s | 0.5 s |
  | Compost_box | 9.6 mm | 2.7 s | 0.10 s | 3.7 s | 1.1 s |
  | Vpenholder_2 | 2 mm | 1.5 s | 0.11 s | 2.2 s | 0.8 s |
  | Flower pot | 5.3 mm | 7.4 s | 0.14 s | 8.3 s | 1.1 s |
  | Flower pot, run away and split | 3.5 mm | 16.6 s | 0.28 s | 20.3 s | 3.9 s |
  | Flower pot, split first | 3.5 mm | 16.8 s | 0.30 s | 18.7 s | 2.1 s |
  | Sample vase, very fine | 0.5 mm | 33.9 s | 1.1 s | 54.2 s | 20.5 s |
  | Woven vase scaffold | 1 mm | 93.5 s | 3.8 s | 104 s | 12.7 s |
  | Jewelry tree | 1.5 mm | 37.0 s | 1.7 s | 45.9 s | 9.4 s |

- **How.** Every check asks for the nearest triangle to many points. The triangles are now in a tree of boxes, and each search starts from the triangle the last one found and leaves out every box farther than that. Before, they were in a grid of cells looked up by a text key, 27 cells or more for every point. The flags and the Gap view come from one pass, and a point that can't be farther than the farthest so far is given up early. On a random shape that a large Triangle size brings down to two triangles, the old checks could take over a minute; now they take milliseconds.
- **Opening a file is faster too**, on most models: the flower pot 0.1 s (before 0.6), PonyBeads_5x 0.6 s (1.3), the woven vase 11 s (36) and the jewelry tree 14 s (36). The faces on each edge are kept in flat arrays instead of a small list for every edge.
- **Memory**: the most the tab holds during a remesh is the same or lower on all 14 (the flower pot 257 MB, before 318; the woven vase 1,681 MB, before 1,992; the jewelry tree 1,412 MB, before 1,420). Between opening a model of 1.5 million triangles and pressing Remesh, the tab can hold 40 to 90 MB more than before, as the browser has less to clear away and does it later.
- **How the answers stay the same.** Where a point is as near to one triangle as to another, the old grid gave the one it met first, and the check for triangles facing away depends on which. That order is now a written rule the tree follows. Old and new were compared on the 101 remeshes 1.14.1 was checked on (every check's answer, 4.7 million searches and 29.8 million edges), and on 24,000 random shapes made to be awkward (4.4 million searches) and 20,000 random lists of triangles: all the same. So are picks, Twist, Aligned rows and the scaffold, which use the same search.
- **New tests** hold the checks of 39 remeshes to fingerprints of every bit from before, and compare each search and each edge with a copy of the old code. The search and the checks were broken on purpose in 29 ways and the edges in 9: a test fails for each.
- **What is left of the wait** is mostly the remesh itself.

## 1.14.3 2026-12-27

- **Fixed: on some models the remesh hung, failed with "memory access out of bounds", or gave a mesh with edges shared by four triangles.** The cause was one thing: two triangles back to back on the same three points, a flat pair that encloses nothing. Clean leaves such a pair where it closes the gap between two faces less than 0.05 mm apart. Where a pair's edge was longer than the Triangle size, the engine split it, which joined the new point to the pair's third point by two edges. A later collapse then left a point with no triangles, and the flips hung on it or read outside the engine's memory. The engine now leaves a pair's edges whole, so a pair comes through as a pair, and the rest of the model is remeshed as usual.
- **Split long triangles first, Twist and Keep as it is** split edges in the app before the engine runs, and split a pair the same way; the engine then refused the model with "The surface has an edge or point shared in a way it can't use". They leave pairs whole too.
- **Real models can meet it.** Of 555 model files opened, 7 have such pairs after Clean. In 5 they are under 0.2 mm long, shorter than any Triangle size in use; the other 2 are test STLs saved while Solid faces was being made. One has four, up to 2.6 mm long. With Sharp edges off, 1.14.1 hung on it at 13 sizes from 0.8 to 2.5 mm and failed at 2.4 mm; with Sharp edges on it finished, with 1 to 9 edges shared by four triangles. 1.14.3 remeshes it at all of them. At the size the app starts with (2.7 mm) nothing went wrong, as the pairs are shorter. The bug was in 1.14.0's engine too, and comes from pmp itself.
- **Every remesh that came out sound before is the same to the last bit**: the 101 remeshes 1.14.1 was checked on, and 10,601 of 11,000 random shapes (83 of them refused, with the same message). Of the rest, 126 hung, 20 failed and 245 came out with edges shared by four triangles in 1.14.1, each with a pair that was split; all 391 now come out sound. The last 8 have no split pair and end as before, stopped with the message that the remesh kept adding points.
- New tests, simplest first: one pair alone and beside a ball at four sizes, then four random open shapes, each in a thread of its own with a time limit, so an engine that hangs fails its test instead of stopping the run. 10 of these 13 fail with 1.14.1's engine and with 1.14.0's; the other 3 are pairs those engines never split or brought through whole. Three more, for the app's own splits, fail without their fix.

## 1.14.1 2026-12-27

- **The remesh is 5 to 10 times faster on most models, and its result is the same to the last bit.** Before, most of its time went into finding the nearest place on the original for every point again and again. Now each search starts from the triangle the point was near last time, a quick test on a triangle's plane comes before the full distance, normals that nothing reads aren't worked out, and the collapse and flip sweeps come back only to edges where something changed. The speed-ups are those made for Vessel Studio 3D 1.23.6, ported by hand onto this app's own changes to the engine (the thin-wall guard, the flip guard, even rims).
- Measured in the app (the production build, Google Chrome 159, M1 Max, 27 December 2026), three runs of each version, alternating; the middle one is given. The remesh is the time the app shows; the wait is from the click to the result. The file exported was the same in all six runs of every model:

  | Model | Triangle size | Remesh, 1.14.0 | 1.14.1 | Wait, 1.14.0 | 1.14.1 |
  | --- | --- | --- | --- | --- | --- |
  | Sample vase | 4 mm | 0.2 s | 0.1 s | 0.8 s | 0.7 s |
  | Test prism, top kept | 1.7 mm | 4.4 s | 0.5 s | 4.6 s | 0.8 s |
  | Vase base | 4 mm | 1.2 s | 0.2 s | 1.9 s | 1.0 s |
  | YogaMatHanger_v3 | 5.7 mm | 1.1 s | 0.1 s | 1.9 s | 0.9 s |
  | PonyBeads_5x | 1.4 mm | 3.1 s | 0.4 s | 4.7 s | 2.0 s |
  | Compost_box | 9.6 mm | 5.6 s | 1.0 s | 8.6 s | 3.9 s |
  | Vpenholder_2 | 2 mm | 6.4 s | 0.6 s | 8.0 s | 2.2 s |
  | Flower pot | 5.3 mm | 6.7 s | 0.8 s | 14.3 s | 8.6 s |
  | Flower pot, run away and split | 3.5 mm | 24.2 s | 3.4 s | 41.3 s | 20.7 s |
  | Sample vase, very fine | 0.5 mm | 44.6 s | 19.9 s | 75.4 s | 56.8 s |
  | Woven vase scaffold | 1 mm | 14.1 s | 8.0 s | 112 s | 108 s |
  | Jewelry tree | 1.5 mm | 63.1 s | 7.6 s | 102 s | 47.9 s |

- **What is left of the wait is mostly the checks after the remesh** (wall gaps, distance from the original), which this version doesn't change. The gain in the remesh itself is smaller, about 2 times, where the result has hundreds of thousands of triangles.
- **Memory**: large models need less (the woven vase 655 MB, before 818; the very fine vase 621 MB, before 718), small ones the same. The browser gives memory in jumps of a fifth, so a few models can still end 2 to 8 MB higher.
- **How the result stays the same.** Where a point is as near to one triangle as to another, the one met first wins, so a search in another order can give another mesh: with the quick search alone, 4 of 92 test remeshes did, Vpenholder_2 at 2 mm among them. The quick search is trusted only where the old order is bound to end at the same triangle; otherwise the old search runs. Old and new engines were compared on 101 remeshes, from a tetrahedron to results of 386,000 triangles, over every remesh option, and on about 8,600 random shapes: all the same.
- **A new test** holds 39 remeshes to fingerprints of every bit from 1.14.0's engine. Of 14 engines broken on purpose, it fails 13; the last leaves out a second safety rule, which made no difference on any shape tried.

## 1.14.0 2026-12-07

- **Twist (look only)**, under Stretched along Z with Aligned rows off, leans the cells round the model on any shape, round or not: −45° to 45°, Off to start, positive rising to the right on the side facing you (counterclockwise seen from above), as with Spiral. Before, cells leaned only with Aligned rows' Spiral, on round models. It is a look, not a printing aid, and its name, tip, hint and the status say so: the cells stay irregular, turned every way, and their lean makes one upper wall of each flatter, so many of their walls lie flatter than Self-supporting's Least angle at any stretch, often more than with Stretched alone (see the table below). Self-supporting and the Overhang view check and flag them as before; for spirals that print, on round models, Aligned rows with Spiral is the one to use.
- **The number is the lean on the widest wall.** The twist turns the model the same angle for each mm of height, so walls nearer the middle lean less: set to 20° at 1.5×, a wall at three quarters of the widest's distance leans 15.7°, one at half 10.8°. A flat wall also turns out of its plane away from its nearest point to the middle, so its cells lean more and are shorter toward its ends: on an 80 mm box set to 30° at 2.5×, about 35° and 1.9× long at the corners, against 30° and 2.5× mid-wall. The hint gives this model's lean on its widest and narrowest walls, how far each is from the upright line through the middle of the model's box (measured to the wall's plane), and the most toward a flat wall's ends.
- **Below 2.5× the hint warns that the lean can wander**: the stretch is little more than the remesh's own unevenness. On test cups and a box the cells' mean lean came out up to 11° off what was set at 1.5×, 4° at 2×, and within 4° at 2.5× and 3×; nothing past 3× was measured.
- How it is made: each level slice of the model is turned about that line and squeezed along Z before an even remesh, so one twist and squeeze give the cells their length and lean on a wall. The model is first remeshed evenly at half the size, its long CAD slivers split first: without that, the engine keeps a CAD model's layout, and a CAD-style cylinder's cells leaned under 1° for 20° and 30° set. Every new point goes back to the same spot of its own triangle, then onto the model on a face turned the same way, so none crosses a thin wall: in the tests every point lies on the model to 1e-9 mm, where only untwisting them would leave them up to 0.27 mm off. Kept faces stay exactly as they are, CAD needles included. Sharp edges and CAD face borders (with Use CAD face borders on) stay lines, and their points and the rims' go back onto the model's own lines exactly: an upright edge twists into a helix that the remesh follows by chords, which on an 80 mm box at 17.5 mm and 30° would leave them up to 0.06 mm off.
- **Thin triangles** in a twisted remesh are judged as the engine made them, twisted and squeezed, as Stretched's are judged squeezed: squeezed back only, the twist's shear read up to 4 % of a cup's triangles as thin at 3× and 30°, where untwisted none are.
- A model with no face within 45° of upright has nothing to lean the cells on: it is remeshed as Stretched, and the step's name, the recipe and the status say Stretched.
- **The Overhang view** reads Twist's cells as if they lay in level rows before the twist (Spiral rows' lattice), exact on round walls: each face's cells have the length and lean the twist gives there, worked out from the twist itself, a flat wall's ends included, so a face's need is Spiral rows' search at that lean, and faces too flat for the lean show red. Level rows aren't the best case once the cells lean (at 2.5× and 20° the flattest wall of a cell in level rows is 43.1°, and 49.6° with the lattice turned 8.8°), so the view is the stricter of the two. Its key says Twist is a look, and that many walls stay flat even on green faces.
- **Self-supporting's advice** says when the cells come from Twist, that they stay irregular and leaning, and points to Aligned rows with Spiral.
- Measured in the app (the production build, Chrome, 7 December 2026), 17.5 mm across, default settings, 3 mm pipes, Self-supporting at 45°: segments too flat to print, of all struts. Twist leaves fewer than Stretched alone only on the cup at 1.5×, more everywhere else, and Spiral rows none where it can be used.

  | Model | Stretched 1.5× | Twist 20° | Twist 30° | Twist 20° at 2.5× | Stretched 2.5× | Spiral rows 20° |
  | --- | --- | --- | --- | --- | --- | --- |
  | Cup 110 mm across (STL) | 464 of 1,074 | 247 of 1,035 | 343 of 952 | 146 of 703 | 64 of 693 | 0 of 779 |
  | Square penholder 80 mm (STL) | 100 of 834 | 275 of 878 | 247 of 874 | 140 of 661 | 77 of 684 | can't: not round |
  | Gil's Vpenholder_2 (STEP) | 120 of 414 | 128 of 386 | 167 of 389 | 81 of 302 | 76 of 323 | 0 of 850 |
- **Twist is slower**, as it remeshes twice, the first time at half the size: best of three in the app, the cup at 17.5 mm 1.1 s against 0.1 s Stretched (its long CAD slivers make the first remesh most of it), Vpenholder_2 0.3 s against 0.1 s, the square penholder 0.1 s against under 0.05 s at 17.5 mm and 1.0 s against 0.1 s at 4.7 mm.
- Known limits: In Count mode the size is worked out as for Stretched, so Twist's triangle count came out 0.80 to 1.04 times Stretched's on test cups and a box (1.5× to 2.5×, 20° to 45°). Sizes below about 1.09 times the slider's smallest are refused when Remesh is clicked, since the first remesh at half the size needs four times the points. Twist isn't offered for the Scaffold tab's own cells, nor with Graded, Aligned rows or a turned stretch.
- Recipes keep Twist, and name it "twisted 20° right (look only)". Recipes from before have none and remesh as they did. A recipe with a Twist and Aligned rows, Graded, or a stretch not along Z is refused, saying why; a stretch turned 180° is along Z, in the remesh, the Overhang view and recipes alike.

## 1.13.0 2026-12-07

- **Solid faces are built into the pipes' own smooth surface.** A flat plate of solid faces is now part of MultiPipe's SubD net: the net's faces on the plate's side of the ring of pipe round its edge come out, flat rings and a fill of triangles close the gap, and one subdivision smooths pipes and plate together, as at a joint. The ring rolls into the plate with no crease, and the struts grow out of it. Before, 1.12 fused a separate plate under the pipes, which met them at hard creases, with lens shapes at each strut's foot: up to 78° between neighbouring triangles on Gil's Vpenholder_2, where now the most is 37°.
- **A base is cut flat a third of a pipe radius above the pipes' undersides** (0.35 radii: 0.5 mm on 3 mm pipes), so its edge is sharp and its foot wide. A model with a base is that much shorter than in 1.12.
- **Match the pipes** puts the plate's top level with the top of the ring: 1.65 strut radii thick on the bed (2.5 mm on 3 mm pipes), 2 radii elsewhere. **Plate thickness** measures up from the bed for a base, and in from the pipes' outsides elsewhere. Thinner, the ring stands up round the plate as a rim; thicker, the plate rises inside the ring and the struts' feet sink into it. Turning Match the pipes off starts the slider at 1.65 radii.
- **Where a plate can't be built in, it is fused on as in 1.12, and the status says why**, with what does build in: "flat solid faces with a ring of pipe all round them". It falls back when the solid faces aren't flat (a patch on a curved wall), are too small for the pipe's blend (16 mm across, in the middle of a floor of 6 mm cells), or when the ring's net opens unevenly round them.
- Plates with holes build in too: a ring-shaped floor's inner ring of pipe rolls into it the same way.
- Measured in the app (the production build, 7 December 2026), default pipes:
  - The sample vase's floor (Flat area, 72 faces), Remesh's cells at 6 mm, Cells: a 1.0 mm plate built in, in 9.0 s, 7.6 s of it joining pipes and plate into one shell; one piece standing on the bed. Its STL is 2,814,574 triangles (141 MB), exported in 6.8 s. 1.12.0 took 11.4 s and made 2,602,928 triangles: the plate's filled middle is finer than 1.12's flat faces were.
  - Gil's Vpenholder_2's floor (one CAD face), Stretched 6 mm across, 3× along Z, Aligned rows: Cells in 5.9 s (4.6 s joining), one piece, STL 1,722,470 triangles (86 MB) in 4.0 s; with the same clicks 1.12.0 took 6.7 s. Woven in 7.4 s (5.4 s), one piece, 1,620,014 triangles (81 MB).
- The status says "Joining the pipes and the plate into one shell…" while that step runs. It still cuts the bed and joins Woven's two nets and any pipes that pass through each other.
- Known limits: on very dense cells (6 mm cells with 2.8 mm pipes) the plate's blend touches the lowest pipes above it at a few struts' feet, in folds about a millimetre long (5 on the test cup). Woven's fibres, weaving up and down, leave faint streaks where they meet the plate. A plate much thicker than the pipes (5 mm on 3 mm pipes) shows small points where some struts meet it. STEP still isn't offered with solid faces.

## 1.12.0 2026-12-07

- **Solid faces.** Paint faces with **Make solid** in the Edit tab (slate in the view; **Stop solid** unpaints them), and the Scaffold tab makes them a solid plate instead of cells, fused with the pipes into one closed shell: a solid base, a flat top, a patch for a label. Before, every face got cells, and a base had to be modelled and joined in CAD. Cells and Woven; Inside ignores them. Painting leaves the remesh as it is.
- **Match the pipes**, on to start, makes the plate a strut thick, centred on the surface as the pipes are. Off, **Plate thickness** sets it, inward from its outer face, from 0.4 mm. The outer face is flush with the pipes' outsides and reaches a strut radius past the plate's edge, so a base stands flat on the bed with a sharp edge, flush with the ring of pipe round it. A plate facing down at the model's lowest point is cut flat there.
- Measured in the app with default pipes:
  - The sample vase's floor, Remesh's cells at 6 mm: built in 11.4 s, 11.2 s of it fusing, one piece standing on the bed; its STL is 2,602,928 triangles (130 MB), exported in 10.2 s.
  - Gil's Vpenholder_2's floor (one CAD face), Aligned rows 6 mm across: every segment climbs at 45° or bridges, one piece, built in 5.9 s; its STL is 1,339,670 triangles (67 MB), in 5.2 s. Woven: one piece, in 9.0 s.
- **Fusing is most of the wait**, about 6 s for a Cells scaffold of 1.3 million triangles and 26 s for a Woven of 4.4 million, at each build and export. The status says "Fusing the solid faces with the pipes into one shell…" while it runs, and the time it gives includes it.
- **STL and OBJ** hold the fused shell, as one object. **STEP** isn't offered with solid faces (greyed out, saying why): its NURBS pipes can't hold the plate yet.
- The fuse is [Manifold](https://github.com/elalish/manifold)'s exact union (Apache-2.0), loaded only by the worker that builds scaffolds. Rhino joins a plate to MultiPipe's pipes the same way, with BooleanUnion, which its users find fragile on many pipes.
- Recipes keep Make solid and Stop solid as steps, picked again by their rules on a changed file, and the plate's thickness. Recipes from before have neither and build as they did.
- Undoing or redoing only Make solid or Stop solid keeps the remesh, as the edits themselves do.
- **A scaffold build that fails now says why** in the bottom bar. Before, once a scaffold had been built, the bar showed "Settings changed: the faded pipes are the last build" over the error, and the reason was only seen on another tab. With every face Solid, Build scaffold is greyed out, saying why.

## 1.11.0 2026-12-07

- **Spiral rows.** A new **Spiral** slider under Aligned rows leans the cells from upright, from −60° to 60° (0, off, to start), the same lean everywhere. The cells then stack in lines that wind round the model like a thread: a positive lean rises to the right on the side facing you (counterclockwise seen from above), a negative one to the left. The rings stay level. Where the model narrows the lines wind faster, since the lean is the same on a shorter ring. Underneath, each band of triangles is the lattice that is equilateral in a metric stretched along the lean, with one edge level. So each ring sits that lattice's shift round from the one below (half a spacing for 1.10's bricks), and the triangles are zipped as that lattice's own, even where the shift is more than a whole spacing.
- **Leaning cells need more stretch.** One of each cell's two upper walls gets flatter as the cell leans. For both to climb at 45° on an upright wall, cells need **1.73×** upright, 1.86× at 5°, 2.05× at 10°, 2.34× at 15°, **2.81× at 20°**, 3.59× at 25° and 5.04× at 30°. The hint and the Spiral tip give the figures for your Least angle. With Self-supporting on for Cells from this remesh, its rule makes the rows that much taller (or the points closer), found from the leaning lattice's own walls. Each cell's top joint is kept at least 30° wide, as 1.10's 75° limit kept upright cells, so upright walls are out of reach past a lean of about 32°. Faces leaning less than this from level stay short of 45°: 48.6° at 5°, 50.8° at 10°, 53.7° at 15°, 57.6° at 20°, 63.3° at 25°, 72.5° at 30° (47.1° upright).
- Measured at scaffold-3's settings (Cells at 17.5 mm, stretched 1.5× up, all pipes 3 mm) under the A1 mini's rule (45°, 7.5 mm bridges), the Cells scaffold checked with no arches (segments too flat; triangles):

  | Model | No lean | 10° | 20° | 30° |
  | --- | --- | --- | --- | --- |
  | A cup 110 mm across, 120 mm tall | none; 564 | none; 516 | none; 430 | none; 456 |
  | Gil's Vpenholder_2 | none; 329 | none; 383 | none; 480 | 55, 35 mm up, climbing too much to bridge; 677 |
  | Vpenholder_2 at 120 mm | none; 605 | none; 703 | none; 979 | 26 at 109 mm, where its top leans 36° from upright, past reach; 1,102 |

  No flagged triangles, one piece each. Without the rule a 20° lean leaves as many flat as level rows do (256 + 64 on the cup, 211 + 22 on Vpenholder_2): Self-supporting is what makes leaning rows printable.
- **At a bed edge, the corner ring takes the wall's count** under a lean. Where the wall needs closer points than its floor, the rings either side of the bed edge differed in count, and the walls across it ran round the wall as well as up, too flat to bridge: 13 segments on Vpenholder_2 at 20°, 18 at 120 mm, 10 and 4 at 5°. Now none. The floor's last row, brought up to a widening corner, also takes the corner's count wherever a lean is set, even where the line already climbs (a 6 mm cone widening at 57° from level, at 10°: 69 too flat and 77 unheld before, now none, with 372 bridges).
- **The Overhang view counts the lean.** A face needs the stretch the leaning lattice's walls need there, from the same search as the remesh. A face steeper than the angle but too flat for the lean shows red with the flat faces, and the face under the pointer says so: walls stretched without end run along the lean, so at 20° nothing flatter than 48.8° from level can reach 45°.
- A lean of 0 lays Aligned rows exactly as 1.10 did, bit for bit. Recipes keep the lean, a lean of 0 isn't stored, and older recipes open with none. The remesh's status line, export headers and recipe step names say which way the cells lean.
- This is geometry; no spiral scaffold has been printed yet. Leaning rows make more triangles, and more of them count as thin, as the status judges them before stretching. The cup goes from 0 % with no lean to 11 % at 20°, Vpenholder_2 to 61 % at 20° and 95 % at 30°, and the 120 mm penholder to 10 % at 10°, 37 % at 20° and 84 % at 30°.

## 1.10.0 2026-12-06

- **A measured overhang rule: 45°, or a short bridge.** Gil's overhang coupon on a Bambu A1 mini (0.12 mm layers, PLA Basic, 3 mm struts, 7.5 mm rungs) printed rungs clean from level to 20° and at 40°. One of two curled at 25°, they curled or failed at 30 and 35°, and at 45° they curled only where a joint's short branches leaned 34 and 36°. So the Least angle now starts at **45°** (it was 35°), and a flat strut can instead print as a **bridge**: a run between two joints held up from below, no longer than the **Longest bridge** (7.5 mm) and with its highest point no more than the **Bridge rise** above its lowest (0.65 × the strut's thickness, about 15° over 7.5 mm). Shorter, steeper bridges and longer ones are untested. Both are new settings in the Printing section, so they can match your printer and profile.
- **The cells stay the triangles' exact dual; the triangles meet the rule.** A Cells wall runs between two triangles' centres, so it is a third of the line between the two corners across their shared edge. With Self-supporting on, **Aligned rows** now lay the triangles so every such line climbs at the angle. Rows are as tall as the lean asks (up to 3×), cells are narrower where taller rows would stray from a curved wall, and a rim's points are no farther apart than the Longest bridge. Before, Self-supporting made pointed arches and moved joints, so the cells were no longer the dual, and a zigzag ran under the rim. At scaffold-3's settings with no arches, segments too flat (rim segments after the plus):
  - A cup 110 mm across and 120 mm tall: 528 + 66 with 1.9's rows, **none** now.
  - Gil's Vpenholder_2: 171 + 22, now **none**.
  - Vpenholder_2 at 120 mm: 318 + 36, now **none**.
  - No flagged triangles on any of them. Narrower cells cost some triangles: 605 against 562 at 120 mm, 329 against 239 on Vpenholder_2, where the cells under its narrowing rim come out as narrow slits (35 % of its triangles thin, judged before stretching).
- Where rows that follow the rule would cut across the model, as round a tube, that part of the profile keeps 1.9.1's rows, so a remesh is never farther from the model than 1.9.1's, and the check shows what stays flat. A soft turn, such as a flared cup meeting its floor, has a row of its own since 1.9.1, so the rule's rows cross it: 60 segments too flat on that cup, against 198. A rim's points are at most twice as many as the cells' size gives, however short the Longest bridge. The rule reaches the remesh only for Cells built from it, not for Woven, Inside or Cells of their own shape.
- **Arches and easing is now a switch, off to start**, for models Aligned rows can't lay out. Recipes from before 1.10 keep it on, with no bridges, as they were built (the Y forks at narrow joints are now placed for the angle, so a rebuilt scaffold can differ there). Each point is eased at most once, by at most 0.3 of a strut, however many rounds the bridges' recheck takes. With it on, short flat struts that pass as bridges are left as they are, and the Y forks the clean-up adds at narrow joints are placed so their pieces keep the angle.
- **Every segment of the pipes' centre lines is checked**, on the curves exactly as MultiPipe gets them, the short branches at joints included (the pipes' surfaces, such as joint undersides, aren't). Whatever stays too flat is **shown in red** over the pipes. The status says how many segments, how high the lowest is, and why: an end nothing holds up, a run longer than the longest bridge, or one that climbs too much to bridge.
- Recipes keep the rule an Aligned remesh was laid to. If the Least angle or Longest bridge changes afterwards, the Scaffold tab says to remesh again. Without a rule, Aligned rows are laid exactly as in 1.9.1, bit for bit, so older recipes give the same mesh.
- **Walls run up the surface at most 75°.** Close to the angle the rule asked for walls nearly straight up the surface, so each cell's two upper walls left its top corner side by side, and the clean-up before MultiPipe split them into forks: a 6 mm cone at 47° from level came apart (4 struts steep of 774, level runs up to 114 mm). Now walls reach the angle on faces leaning at least 47.1° from level (for 45°); nearer it, rows are 3 times taller with no closer points: 404 steep and 620 too flat on that cone, against 1.9.1's rows' 996 too flat.
- **Walls rising off a floor are held at the bed.** Across the corner where a wall meets its floor, a Cells wall runs from the floor's last ring to the wall's first row. On a wall widening off its floor that line ran out over the floor too: a whole ring at 44° on a cone at 57° from level, under 45°, so nothing above it counted as held and no level wall as a bridge. Now the floor's last ring comes up to the corner, and takes its count, until that line climbs at 46°: that cone goes from 163 segments too flat and its rim's 326 unheld to none, with 372 bridges, and the cup flared 40° from 82 + 140 to 60 + 84. Within a few degrees of the angle the ring would have to come closer than a quarter of a row, so the walls across the corner stay a little flat.
- **The Overhang view follows the rule.** With Self-supporting on for Cells built from the remesh, it counts the rows the rule lays and their closer points, with the same functions as the remesh, and the face under the pointer says both. At 45° and 1.5×, Vpenholder_2 goes from all amber in 1.9.1's rows to 83 % green, the rest on the bed. On 6 mm cones at 57° and 49° from level, 2.7 % and 7.7 % of the struts the remesh builds stay flatter than 45°, against 53 % and 62 % in 1.9.1's rows. Nearer the angle green is the best case: 30 % at 48°, against 62 %.
- The Overhang key's examples use 45°: cells pointing up need 1.73× stretch on an upright wall and 2.45× on a face at 60° to level.
- This is geometry checked against one coupon. No scaffold built with the rule has been printed yet, and other layer heights, materials and pipe sizes need their own numbers.

## 1.9.1 2026-12-06

- **The Overhang view knows Aligned rows.** With Aligned rows on, it counts their taller rows on leaning walls, so it shows Aligned rows' best case rather than the plain remesh's. At 1.5× along Z and a Least angle of 35°, the amber band on Gil's Vpenholder_2 and the 120 mm penholder (19 % of the surface, needing up to 2.07×) turns green, and so does the sample vase's 17 %: the view now predicts their cell walls climb at 37 to 41°, mostly 41°. Before, it showed them short of stretch.
  - Pointing at a face reads what the cells need there, what Aligned rows give, and how much taller its rows are.
  - Checked against Aligned remeshes and Cells scaffolds built through the app's own code, at Triangle size 6 mm. This is geometry, not prints. On cones leaning 0 to 55° from upright, in and out, at 1.5×, nine tenths of the slanted cell walls climb at 36° or steeper on every cone the view shows green. On every cone it shows amber, more than a tenth are under 35°. The flattest tenth starts at most 1.1° below what the view predicts.
  - If Aligned rows can't be used on the model (not round, openings in its wall, kept faces), the key says why and shows the remesh without them.
  - Still a best case. Rows are made less tall where the profile curves tightly, a few walls lie level where neighbouring rings differ in count, and on steeply narrowing walls some slanted walls fall a degree or two short. On a cone narrowing at 42° from upright, 8.6 % of the struts are flatter than 35°.
- **Aligned rows keep a ring at soft corners.** A corner of the profile turning more than 30°, but less than the Sharp edges angle, is now a ring of its own, without being kept as a sharp edge. An example is a bowl's floor meeting a wall that widens between 30° and 60° from upright, with Sharp edges at 60°. Before, rows crossed such a corner and cut it, and the remesh made the rows on that part of the wall even to stay near it.
  - This only matters with Sharp edges set above 30°, as in scaffold-3's recipe (60°), or with Keep sharp edges off. At the default, 30°, such corners are kept as sharp edges and were rings already. With CAD face borders on, so was a STEP model's border between its floor and wall faces.
  - At scaffold-3's settings (Sharp edges 60°, 1.5× along Z), Triangle size 6 mm, on a cone widening at 37° from upright: 198 triangles off the model → none, and 2.6 s → 0.4 s.
  - On cones widening at 33 to 42°, struts flatter than 35° fall from 18–31 % to 2 %.
  - A bend within a quarter of a row of another ring is left out, the lowest kept first, so a small chamfer doesn't make sliver triangles and a chamfered bed edge stays a ring. A 1 mm chamfer at a bed edge keeps both its corners, and goes from 66 triangles off the model to none.
- **Rows are made less tall only near the curve that needs it.** Aligned rows make rows less tall where they would cut a curved profile, and that used to apply to the whole straight segment next to the curve. On a cone widening at 37° with an 8 mm round at its bed edge, rows up to 39 mm above the bed lost a seventh of their height: 6.2 mm apart in height, against 7.2 above. Now they are 7.1 mm apart from 12 mm up.
  - Where nothing is made less tall, the remesh is exactly as before: the cup, the sample vase and both penholders come out the same, triangle for triangle, so 1.9.0's numbers stand.

## 1.9.0 2026-12-06

- **Aligned rows, for Cells that need few arches.** A new switch under Stretched in the Remesh tab, for round models (turned about Z, such as cups, vases and penholders) stretched along Z, not turned. The triangles are laid in level rings round Z, each ring shifted half a spacing from the one below, like bricks, so the Cells scaffold's cells are pointy-top hexagons. On an upright wall their walls stand upright or climb at about atan(k · tan 30°) from level: 41° at 1.5×, steeper where cells narrow (44° at the flattest on a straight cup). That clears a Least angle of 35° from about 1.22×, but 45° only from 1.73×; the hint works it out from the Scaffold tab's Least angle. Before, the remesh placed its points without regard to Z, so cell walls came out at any angle and Self-supporting had to fix many of them; the Overhang view's best case, cells pointing up, is now what you get on a round model. Off by default. At scaffold-3's settings (Cells at 17.5 mm, stretched 1.5× up, all pipes 3 mm, Least angle 35°):
  - Struts flatter than 35°: a cup 110 mm across and 120 mm tall 29 → 0, Gil's Vpenholder_2 78 → 23, the 120 mm penholder 214 → 13.
  - With Self-supporting on, arches and eased joints: the cup 10 and 42 → none, Vpenholder_2 42 and 63 → 9 and 28, the penholder 66 and 255 → 13 and 0. No strut is left flatter than 35° in either.
  - The wall's down-facing surface flatter than 35°, with Self-supporting: Vpenholder_2 181 → 128 mm², the penholder 560 → 475 mm². On the cup it grows, 423 → 713 mm²: most of it (595 mm²) is the Λ-shaped crotch under the joint at the top of each cell.
  - Smallest triangle angle: the cup 32.4° → 36.7°, Vpenholder_2 32.7° → 37.7°, the penholder 31.3° → 28.9°. Triangles flagged as off the model: Vpenholder_2 21 → 0, none on the others either way.
  - This is geometry: no print has proven it yet.
- Rims and sharp edges, such as the bed edge, are rings of their own, evenly spaced and exactly on the model's rim and edges.
- Where the wall leans, rows grow taller, up to twice, so the cells' walls climb as on an upright wall, up to a lean of about 37° from upright at 1.5×. On a cone narrowing from 60 to 15 mm radius over 90 mm (its wall leaning 27° in), 22 struts are flatter than 35°, against 82 with even rows and 239 with the plain remesh. Where taller rows would leave triangles too far from a curved wall, those rows are made less tall and laid again, up to 12 times; no test model is left with a flagged triangle.
- A ring keeps the last ring's number of points while their spacing stays within 75–100 % of the aim, so cells are no wider than the aim (except round a pole, on a level floor), which would flatten their walls. Where neighbouring rings differ in count, each point lost or gained makes a pair of five- and seven-sided cells with one level wall between them, and Self-supporting arches it. All 13 flat struts left on the penholder are such level walls; on Vpenholder_2, 9 of its 23 are, and the other 14, near its rim where the rings shrink fast, lie just under 35° and are eased.
- It says why when it can't be used, and the model stays as it was: a model more than 0.3 mm (or 0.6 % of its radius) from round; one with openings in its wall or only part of a turn (its surface more than 3 % off its profile turned round, or more rims than its profile has), which the rings would cover over; a stretch not along Z or turned (the switch is greyed, and its tip says so); kept faces. It isn't offered under Graded, with Stretched too or not. Recipes keep the switch, and older recipes open as before.

## 1.8.0 2026-12-05

- **Finer at rims.** Graded can now make its triangles finest along the rims and sharp edges you pick, growing evenly to the Largest size over a **Reach** you set, measured along the surface (inspired by the net-like veil of the bamboo fungus). Pick them from a list (Rim at the top, 116 mm); pointing at one shows it in the view. On Gil's Vpenholder_2 (12 mm across, 3 mm smallest, stretched 1.5×), the edges round the top rim go from 9.6 to 2.4 mm while those near the base stay about 8.6 mm.
- **Follow curves** can be turned off in Graded, so a rounded model is graded from its rims or painted sizes alone. Before, its curves made it fine everywhere.
- **Graded and stretched at once.** Graded has a **Stretched too** switch with the usual stretch controls. Before, a remesh was one or the other, and a recipe with both was refused.
- **The Overhang view** colours the model by what a scaffold's cells need to climb at the Scaffold tab's Least angle: green where your stretch is enough for cells pointing up, amber where they need more (with how much), red where the surface itself is flatter than the angle, so struts there print as bridges or need supports. Its key gives each share and reads the face under the pointer. It is a best case: it assumes cells pointing up, the way that climbs best. The remesh turns its cells every way, so even on green faces some walls stay flatter than the angle, for Self-supporting to steepen.
- Recipes keep Finer at rims (each pick found again by where its line is and how long, so of a thick cup's inner and outer lip the right one), Follow curves and the stretch. A new model starts with no picks.
- On phones, the six view buttons fit across without scrolling.

## 1.7.0 2026-12-05

- **Self-supporting Cells, so a lattice can print without supports.** A new Printing section in the Scaffold tab. With **Self-supporting** on (the default for Cells), no strut leans flatter than the **Least angle** (35° to start, 10 to 60°), measured from level with Z up (55° from vertical). Flat cell tops become pointed, gable-shaped tops, two straight halves climbing at the angle; struts only a little flat have their joints eased steeper instead. Struts on the bed and along rims and sharp edges keep the model's line, and no change may leave a joint in mid-air, crowd another, or lift an arch over the rim. Gil's 120 mm penholder, built as the scaffold that curled at 25.8 mm on an A1 mini (Cells at 17.5 mm, stretched 1.5× up, 3 mm pipes): 214 struts were flatter than 35°, none are now (66 arches, 255 joints eased), and it is still one piece standing on the bed; its wall's down-facing surface flatter than 35° falls from 1,168 to 560 mm², mostly joint undersides now. The status says what it changed, and names any strut it couldn't fix with the flattest angle. This is geometry: no print has proven it yet.
- The Least angle is a setting so it can match your printer: 45° is the usual safe rule, and 35° suits PLA on a well-cooled printer. Print struts at a few angles at your layer height, nozzle and pipe size, and use the flattest that comes out clean, 5° steeper. 35° is a starting point until Gil's overhang test print is read.
- Not yet for Woven or Inside: the switch is greyed there, and its tip says why.
- **Recipes keep the Scaffold settings.** A saved recipe now holds the Scaffold tab's settings, Self-supporting and its angle included, and running it brings them back. Before, only the remesh steps were saved. Recipes from before 1.7 open as they did.
- **Evenly spaced rims.** Rim points now slide along the model's own rim to even spacing, staying exactly on it, and rim corners stay put. Before, the remesh only added or removed rim points where they were, so a round rim at a large size came out with short and long edges alternating and thin triangles fanned under the short ones (Gil's picture of the penholder's top). The 120 mm penholder at 17.5 mm stretched 1.5×: rim edges 7.3–14.5 mm → 11.5–11.6 mm, smallest angle beside the rim 31° → 40.5°; the DG vase at 15 mm 14° → 34°; the sample vase at 15 mm 15.5° → 34.8°. Where a rim was already even, as on the sample vase and vase base at 4 mm, the remesh is the same as before. Under Cells this also leaves fewer flat struts beside the rim.

## 1.6.8 2026-12-05

- **Short pipes between two joints are joined as Rhino's.** The Scaffold's pipes now come from hippo-pipe 1.4.0. Where two joints are so close that the pipe between them has no ring, its two ends are joined directly, and drawn from the joint with fewer points round it Rhino places the triangles as it does at a pipe's far end, measured from its own first point of that joint; before, the point left over always went to the nearer neighbour. A box lattice has many such short pipes: in the Inside lattice of a 40 × 30 × 20 mm box, 179 of its 10,430 quads change (78 of its 10,224 smoothed points move with them). Against Rhino, in a Voronoi box lattice of 985 pipes: 98.3 % of faces (98.2 % before).

## 1.6.7 2026-12-05

- **Pipes between two joints turn and join as Rhino's.** The Scaffold's pipes now come from hippo-pipe 1.3.0. A pipe's rings take their turn from a pair of points, one at each joint; that was the pair closest in angle round the pipe, and Rhino's MultiPipe takes the pair nearest each other seen along the pipe. Where a straight pipe meets a joint with more points round it, the triangles there are now placed as Rhino places them. A box lattice is almost all straight pipes between two joints: in the Inside lattice of a 40 × 30 × 20 mm box, 39 of its 10,224 points move (by 0.14 mm typically, 0.58 mm at most) and 73 of its 10,430 quads change; the pipes' total surface is the same to 0.001 %. Against Rhino, in a Voronoi box lattice of 985 pipes: 99.77 % of points (99.59 % before) and 98.2 % of faces (97.9 % before).

## 1.6.6 2026-12-04

- **No kinks in a kept edge from folded slivers.** Remeshing PorousPot_body at 32 mm left a 3 mm kink in its base edge among 18 mm edges (Gil's picture). Two causes, both fixed:
  - **The remesh made the sliver.** pmp's edge flips, which even out how many edges meet at each point, looked at counts only. One flip joined two neighbouring points along the sharp base edge, so a wall triangle lay flat along the edge, folded over against the base. The engine now takes a flip only where neither new triangle has an angle over 160° or faces against the two it replaces. Remeshing that pot at 6 mm made one such sliver before, none now.
  - **A file that already has one is mended on opening.** Its two 180° folds looked like sharp edges, so the remesh kept them and the point between them. Clean now flips the long edge of a folded sliver, and the model card says "1 folded sliver fixed". Of the 12 test models, only Gil's remeshed-twice pot had one.
- Triangle counts move by under 1.5 % with the same share of thin triangles (the vase base at 4 mm: 6,299 → 6,285 triangles; the sample vase: 6,104 → 6,118).

## 1.6.5 2026-12-04

- **Pipes between two joints are joined round as Rhino joins them.** The Scaffold's pipes now come from hippo-pipe 1.2.0, which joins each pipe's rings at the turn Rhino's MultiPipe takes: the one with the least total distance between the points it joins. The turn with the least total angle, used before, agrees almost everywhere but not where a pipe's ring sits about 45° off a joint, and a box lattice is almost all pipes between two joints: in the Inside lattice of a 40 × 30 × 20 mm box, 1,133 of its 10,430 quads now join differently. Every point stays where it was, and the pipes are no more twisted (the quads' total size is the same to 0.01 %; the most stretched is a little less so). Against Rhino, hippo-pipe's grown networks now match 99.89 % of faces (99.71 % before).

## 1.6.4 2026-12-04

- **A woven base weaves like the walls.** In 1.6.2 and 1.6.3 the pale (triangles') net lay flat on the bed across a woven base, with only the green rising and dipping, so the base read as a flat pale grid. Now the base is woven round a surface raised by the Weave depth, as every other face is round its own: both nets' points sit up off the bed, and at each crossing the strand going down just reaches the bed and the other rises. Both nets still stand on the bed, at their down crossings and the base ring.
- Beside the base's edge the green points sit at least 1.4 gaps up and the green crosses the edge half a gap up, so the green clears the pale strands coming down to the bed there and its strand across the edge folds gently enough for the clean-up to keep it.
- With pipes fitted to the cells, the sample vase at 6 and 8 mm and solid cups at 6 and 7 mm touch nowhere (1.6.3 touched in 1 place on the sample vase at 8 mm), each net is one piece on the bed, and the closest gap on the sample vase at 8 mm with 0.8 mm pipes is 0.35 mm (0.28 mm in 1.6.3).

## 1.6.3 2026-12-04

- **A woven base's green net reaches the bed.** On a woven base the green comes down to the bed only where it passes under, at single points, and the smoothing rounded those dips off: in the exported STL the green's lowest point was 0.29 mm above the pale's (with 0.8 mm pipes), so it would start in mid-air on a 0.2 mm first layer. There it now dips a pipe's radius below the bed line, and both nets' lowest points are level (0.07 mm apart).

## 1.6.2 2026-12-04

- **A woven base has both nets.** In 1.6.0 a base lying on the bed carried the green net alone, flat, because there is no room under it. On a base of one sheet, such as the sample vase's, there is room above: now each crossing has one strand on the bed and the other rising, and the green points sit the gap above the bed, clear of the pale strands lying beside them. The triangles show in the base again, both nets still stand on the bed, and the sample vase at 8 mm with 0.8 mm pipes touches nowhere. Where a floor sits just above (a cup with a 3 mm floor) or the base reaches a rim (a sheet laid on the bed), the whole base still carries the green net alone; deciding face by face left pale islands under a floor.
- **No hanging walls in Cells.** On a very coarse remesh its folds become sharp edges, and some cells' walls stopped there with nothing to meet (9 on the sample vase at 31.8 mm), their round ends pushing into the pipes beside them as creases. They are trimmed back to their joints.
- **No creases from traced edges.** The true hard edges of 1.6.0 kept the model's points along an edge, some a fraction of a millimetre from a joint, where MultiPipe creased the pipe. No traced piece is now shorter than a pipe's width, so a traced edge keeps within about 0.05 mm of the model's (0.06 mm where a pipe is wider than the model's points are apart).
- Built on 1.6.1's hippo-pipe 1.1.0.

## 1.6.1 2026-12-03

- **The pipes come from hippo-pipe 1.1.0**, which builds crowded joints closer to Rhino's MultiPipe: hull corners closer than ρ stay apart where fusing them would leave a pipe's mouth fewer than 4 points, as Rhino does, and a pipe's first ring is joined to its mouth at Rhino's turn (random forks against Rhino: 539 → 581 of 600 exactly).
- What you'll see: very little. Cells on a cup at 7 mm are unchanged; Woven has 198 more quads of 361,116, with the same 18 touching places and reach; Inside lattices in a 40 × 30 × 20 mm box change by 2 to 14 quads and still stay entirely inside it. Every scaffold is closed, as before.

## 1.6.0 2026-12-03

**Woven prints as two whole pieces, both on the bed.** Before, the cells' (green) net stopped short of every rim and sharp edge, so each region between two of them was a loose piece, most of them off the bed: 2 on the sample vase at 8 mm, 5 on a cup with a 3 mm wall, 25 on the springpot, and Bambu Studio warned of floating regions. Gil's plan: weave the green across the sharp edges, give each net its own ring at the rims, and follow the model's true edges.

- **The green net crosses sharp edges.** Round the edge's convex side, as a strand round a post: out from its face, across, and in to the cell on the other side, past the pale pipe that stays on the edge, only as far out as it needs to clear that pipe (a cup's 3 mm rim strip: 2.95 mm above the rim at 8 mm, where a first try stood 5.9 mm). Next to a kept edge the green goes over and the pale under, so the green there is one outer layer. Each net is one piece on the sample vase, the DG vase, the cups, an open box and an open lampshade, and in the springpot's curves (its Woven build is over the size limit at 8 and 10 mm).
- **Rim rings.** Along a rim, the triangles' net ends on an outer ring and the cells' net on an inner one beside it, under a **Rim rings** switch, on by default and shown only on a model with rims. **Ring gap** (0.4 mm to start) is the least gap between a ring and the other colour's pipes beside it; the two rings print about twice that and a strut's thickness apart. **Ring thickness** starts at the Joint thickness. A rim on the bed, such as a lampshade standing on its open end, has its two rings side by side on it.
- **Both nets on the bed.** Nothing goes below the model's lowest level: in 1.5.5 strands sunk under the base dipped about 3 mm below it, so a print stood on scattered strand tips instead of its base. A face lying flat on the bed now carries the green net alone, flat, as a woven basket's base (a sheet laid on the bed: green cells framed by the pale rim ring); along a sharp edge on the bed the green crosses flat and the pale edge pipe becomes an outer base ring beside it. Under a sloping bottom, such as a bowl on a small foot, strands going down stop at the bed (they went 1.6 mm below it).
- **True hard edges, in Cells and Woven.** The pipe along a rim or sharp edge follows the model's own edge, traced on the model as opened, within 0.05 mm, with corners only where the model has them. Before, it followed the remesh triangles' edges: a round rim became a polygon, about 0.4 mm off on the sample vase at 15 mm (0.6 mm on the DG vase).
- **The status says how many pieces**, and whether they all stand on the bed: "Each net is one piece, and both stand on the bed", or how many need supports.
- With pipes fitted to the cells (0.8 mm and thicker): the sample vase at 6 and 8 mm, a solid cup, an open box and an open lampshade touch nowhere; the cup with a 3 mm wall touches in 18 places, 14 of them on its 3 mm rim strip, and the DG vase in 19, all at its rim. Each net stands on its pipes' round bottoms, a strip about 0.6 mm wide. A strip between two sharp edges narrower than about four pipe widths crowds the pipes.
- Bambu Studio still warns of floating regions on the sample vase at 8 mm (sliced for an A1 mini, no supports: 5 h 15 min, 27 g): no piece floats, but horizontal spans such as the rim rings start as islands, which print as short bridges.
- Pattern numbers weave the same away from the edges; next to a kept edge the over and under is now set as above.

## 1.5.5 2026-12-03

From three QAs of Woven (a maker's print jobs, a first-time user, and the code and claims), and two pictures of hanging strands.

- **No more hanging strands.** A sharp fold in the curves is now joined past, not cut: the clean-up before MultiPipe used to drop both segments at a point folded under 45°, which left the curve on either side hanging as a round-ended stub. And a corner triangle, between two sharp or rim edges, no longer grows a green strand into the corner. On a cup with a 3 mm wall at 12 mm, its cells stretched 3× and turned 45°, 15 stubs → 0; on the sample vase with cells stretched 3× at 5.1 mm, 56 → 0. Inside's lattices keep a few more struts for it, every point still inside.
- **Woven keeps inside walls thinner than the weave.** The check for a wall's other face looked from the strand's tip, and when the wall was thinner than the depth the tip was already past it, so nothing was found and the strands went through. It also looks from the crossing now. With 0.8 mm struts at 7 mm triangles, a cup with a 1.5 mm wall touched in 2,884 places, now 162 (0.8 mm pipes on both faces fill most of that wall); a 2.5 mm wall at 10 mm, 774 → 15.
- **The advice after a build fits the model.** It suggests a smaller Weave depth only where a wall held the weave back. On the sample vase at 5 mm, whose touches are at its sharp base edge, a smaller depth made them worse (105 → 359 at 20 %), and it now says thinner struts or larger cells. It also says when the two nets pass closer than 0.3 mm, which may fuse in a print: before, 0.21 mm apart counted as touching nowhere.
- **A refused build says what would fit:** "Remesh at a Triangle size of 5 mm or more" for the sample vase at 4 mm, which builds at 5 mm. Woven's size estimate is now measured (23 quads a segment, not 20), so a build is less often refused after it has run, and a far-too-large one is refused before its curves are made.
- **Pipes thick enough to print.** Fit to the cells keeps struts at least 0.8 mm thick, two lines of a 0.4 mm nozzle, where the cells are big enough for it (0.5 mm before at 4 mm cells). The thicknesses follow the cells as they change, until you set one, so the sliders always show what a build makes; before, they were fitted on the first build only, after showing other values.
- **Weave depth stops at 60 %.** Past that the strands would fold too sharply, so the top of the slider made almost no difference (at 100 %, 6.95 mm apart instead of 10.2).
- **Clearer Scaffold tab.** A key for Woven's two colours. STEP greyed out, with the reason, when it would be too large, instead of failing. An STL over 50 MB is flagged as large. The stale message says the faded pipes are the last build. "Building the pipes…" once a cells' own remesh is done. The view's mode buttons are greyed out while the pipes show. On a phone, the view scrolls back into sight after a build. Discarding a model mentions an unexported scaffold. The Pipes note is in plain words, with the MultiPipe credit in its tooltip.
- Built on 1.5.4's hippo-pipe engine; none of these numbers depend on it (they are measured on the curves before MultiPipe).
- Still to come, as a new feature: a base ring and fusing the two nets so a woven piece stands and prints as one part (the maker's review found up to 23 loose pieces, most off the bed), and a lighter mesh for FDM.

## 1.5.4 2026-12-03

- **The pipes come from [hippo-pipe](https://github.com/gil336699/hippo-pipe) v1.0.0**, MultiPipe's own repository: the engine moved out of Vessel Studio 3D so both apps share it. Its rules were worked out by running Rhino's MultiPipe and comparing, and it builds Rhino's own net, point for point, in almost every case tested (99.98 % of the points of 49 grown networks).
- It brings MultiPipe's changes since Vessel Studio 3D 1.21.1: the close corners of a crowded joint are fused in the order Rhino fuses them, and a joint's points may reach 12 times its radius, as far as Rhino's own joints reach (it was 9; 1.5.1 called that 6 times, loosely).
- What you'll see: almost nothing. Cells on a cup at 7 mm are unchanged; Woven has 4 more quads of 376,034 and strays at most 2.03 pipe radii from its curves (1.97); Inside lattices in a 40 × 30 × 20 mm box change by a few quads and still stay entirely inside it.
- Building from source: the submodule is now `vendor/hippo-pipe`. In an existing clone, after pulling, run `git submodule sync` and `git submodule update --init`.

## 1.5.3 2026-12-03

- **Woven's Voronoi net stays joined.** Before MultiPipe, the curves are cleaned, and a point where a curve folds back sharper than 45° is dropped as a hairpin, with both its segments. Woven made such points: a peak lifted high over a narrow triangle, and a Voronoi point beside a sharp edge or rim, which has two strands only, both rising steeply. Dropping them left Voronoi strands hanging as round-ended stubs: 14 on the sample vase at 7.1 mm, 22 at 5 mm, and 228 with its cells stretched 3× up Z. Now no strand is lifted so far that it folds sharper than 60° at its peak, and the two peaks beside such a Voronoi point come down together until its strands open to 60°. Every Voronoi strand reaches its joints: 0 open ends on all three.
- The strand going out at a thin wall again goes farther, to keep its crossing twice the depth apart, now that its peak can't fold sharp enough to be dropped: the cup with a 3 mm wall touches in 7 places at 7 mm triangles and 123 at 5 mm (142 in 1.5.2).

## 1.5.2 2026-12-03

- **Woven pipes no longer meet inside thin walls.** Each crossing lifted one strand out of the surface and sank the other in, both by the Weave depth, so in a wall thinner than twice that the strands sunk from its two faces met in the middle: a cup with a 3 mm wall and floor at 7 mm triangles had 1,340 touching places. Now a strand goes in no farther than 2.5 pipe radii short of the middle between its face and the wall's other face, a side wall beside a narrow rim, or the wall at an inside corner. Its partner keeps the depth, going farther only if the two would pass closer than 2.5 radii. That cup now touches in 6 places; at 5, 8 and 10 mm triangles, 1,574 → 142, 1,228 → 11 and 784 → 4, and the weave keeps its struts (open ends at 5 mm 138 → 0). A solid model is woven as before but beside its sharp edges, where strands sunk from the two faces meet inside it: on a solid cup at 7 mm, 128 of its 2,175 crossings are woven shallower there.
- Woven's second net keeps its points 2.5 pipe radii off sharp edges and rims where the triangle allows, and the strands' normals count every triangle round a point the same, so fewer pipes meet along sharp edges (a solid cup at 5 mm: 46 → 32).
- When the pipes still touch where a wall is thin, the status says thinner struts part them, not a deeper weave.
- A wall thinner than about four pipe radii still can't be woven from both faces: a 1.5 mm wall touches nearly everywhere, as before.

## 1.5.1 2026-12-03

- The pipes come from Vessel Studio 3D 1.21.1. Its MultiPipe now keeps every point of a joint within 6 times the joint's radius, so struts leaving a joint almost side by side, or folding back, no longer throw a spike, even before Remesh Studio tidies the curves. Rhino-style joints are otherwise built as before, and joints of four or more struts get their side points as Rhino adds them (from Vessel Studio 3D 1.20.4).
- What you'll see: on a cup at 7 mm, Woven pipes stray at most 1.8 radii from their curves, down from 2.9; an Inside lattice in a 40 × 30 × 20 mm box still stays entirely inside it, with about 4 % more quads; Cells are unchanged.

## 1.5.0 2026-12-03

Three reviews of the Scaffold tab (a maker's jobs, UI and UX, and code and claims) found about 40 problems. This release fixes the ones that change what you get:

- **No spikes.** An Inside lattice sent a cone up to 36 mm out through the skin, and other struts up to 3.8 mm out: MultiPipe builds a spike where two struts leave a joint side by side, an open end nearly touches another strut, or a strut folds back. The curves are now tidied first (close points joined, near ends joined, narrow pairs split into a Y, hairpins dropped), and struts stop the Edge clearance inside the skin with their round ends, not their centre lines. The README's box now has every point of its pipes inside it.
- **Woven's nets stop running into each other.** They crossed in 10 to 63 places, all at the vase's sharp base edge, where the surface turns too sharply to part two strands. Strands no longer cross rims or sharp edges (the cells stop there, as in Cells), and the status says if the pipes touch anywhere: on the sample at 7.1 mm, nowhere. Weave depth starts at 40 % of an edge, shown as a percentage.
- **A size limit.** A fine remesh could make a weave of 55 million triangles and take the tab down. A scaffold of more than 750,000 quads is refused before it is built, with what to change; the view and the files are always smoothed at least once and kept under 6 million triangles; a STEP over 200,000 faces is refused; and the tab gives each file's size before you export.
- **The bottom bar and the Export tab know the scaffold.** On the Scaffold tab the bar's main button is Build scaffold (Space), and Export scaffold saves its STL, OBJ or STEP; the Export tab has them too. The quick start and the ? help explain Cells, Woven and Inside.
- **Building with cells of their own** shows its own progress, "Making the cells' own remesh", with Stop; it showed "Remeshing" and Stop dropped the build.
- **Opening another model clears the scaffold**, which stayed drawn over the new one, and Inside switches to Cells on an open model.
- **A changed scaffold fades** until you build again, and the bar says so. Changing Sharp edges, Rim corners or CAD face borders now marks cells of their own as changed, and showing the Original no longer does.
- **Thickness, not radius.** Joint, Strut and End thickness are the pipes' widths, as makers measure them (a "Strut size 0.5 mm" was a 1 mm strut). Below 0.8 mm the tab says it is too fine for a 0.4 mm nozzle. Strut thickness now shows on short struts too, and the thicknesses follow the cells until you set one yourself.
- Plainer words (Scaffold type, Pipes, joints), the stretch's blue arrow for cells of their own, and claims put right: the pipes are Vessel Studio 3D's MultiPipe, modelled on Rhino's, not Rhino's code; Woven is inspired by a Delaunay–Voronoi interweave, its cells are centroid cells, and its crossings are chosen one by one.
- The pipes come from Vessel Studio 3D 1.20.3, which builds joints of four or more as Rhino does. A reference test now shows when moving the pin changes the pipes, and a clone without the submodule says how to get it.

## 1.4.0 2026-12-03

Cells apart from triangles.

- **Cells from: Own shape** (Scaffold tab, Cells and Woven). A scaffold's cells can come from a remesh of their own, Even or Stretched, with their own size, direction and stretch, made when you build. The remesh you export stays as it was, with its recipe step and size, so the cells can stretch while the triangles stay even. Before, a scaffold's cells were always the remesh's, so stretched cells meant stretched triangles too.

## 1.3.1 2026-12-03

- **Scaffold pipes look smooth in the view.** A scaffold of more than 150,000 quads was drawn as its bare MultiPipe net, so its joints looked flat and lumpy; now the view always subdivides it at least once (twice when that stays under 2.5 million triangles). The exports were already subdivided twice.
- **Woven weaves deeper to start**: Weave depth 0.5 of an edge rather than 0.3, so the strands arch clearly over and under, as in the Blender study (about 0.6).
- The model's triangles are no longer drawn behind the pipes in the Triangles and Quality views.

## 1.3.0 2026-12-03

Scaffolds: pipes round the remesh's cells, as Rhino's MultiPipe builds them.

- **Scaffold**, a new tab after Remesh: pipes built round curves from the mesh, as Rhino's MultiPipe builds them. **Cells** puts a pipe along every wall of the remesh's Voronoi-like cells, rims and sharp edges kept; **Woven** weaves those cells over and under the triangles' edges, after a Delaunay–Voronoi interweave made in Blender; **Inside** fills a closed model with a 3D Voronoi lattice. Set the Node, Strut and End sizes (or fit them to the cells), build, and export STL, OBJ (a weave's two nets as two objects) or STEP (NURBS, closed solids).
- The pipes are Vessel Studio 3D's MultiPipe (Forks: Rhino, 1.20.2), used from its repository as a git submodule, so an update there comes here with `git submodule update --remote`.

## 1.2.0 2026-11-30

Graded and stretched triangles, and a Gap view.

- **For any maker, not only Growth Studio.** The Triangle size now runs from about a million triangles (0.32 mm on the sample vase) to half the model's radius (32 mm), on a slider that steps by ratio; before, it stopped at Growth Studio's 0.05–0.25 of the radius (3.2–16 mm). A hint says when a size is outside what Growth Studio splits at, without stopping you. The estimate gives the STL's size instead of Growth Studio's 30,000-triangle mark, which stays in the Growth Studio panel. The Send tab is now **Export**, with Send to Growth Studio after the exports, and tooltips speak to printing, CAD, simulation and patterns as well as growing.
- **Graded**, now live in the Remesh tab: triangles smaller where the surface bends, between a Smallest size and the Largest, so most stay within **Follow curves within** (0.05 mm by default) of the curve. On the yoga hanger it took the flagged triangles from 152 to 2 and the farthest gap from 0.83 to 0.14 mm, at a cost: 44,560 triangles against 5,114. Where the surface hardly bends past the target it makes the same mesh as Even. The hint gives the range of counts it can make.
- **Finer, Coarser and Reset size** in the Edit tab paint the selected faces half or twice the size for a Graded remesh, shown in teal and sand. Undoable, kept through deletes, and recorded in recipes.
- **Stretched**, now live: triangles up to 6 times longer along X, Y or Z, turned by an angle if needed, for cells and patterns that run one way. A blue arrow in the view shows the direction. Sharp edges and rims are kept as found on the model, and kept faces come back exactly. Faces the direction runs along get the full stretch; faces facing it stay even. The estimate is within 5 % on four of five models, and 21 % over on the yoga hanger.
- **The Gap view** colours each new triangle by how far it sits from the model before the remesh, in mm, with a legend and the gap under the pointer. Farthest apart in the panel now measures the same way, at edge midpoints and corners as well as centres, so it reads about half again higher than in 1.1 (0.073 against 0.049 mm on the sample vase).
- Recipes record Graded and Stretched, and 1.0 and 1.1 recipes still remesh evenly. OBJ and cell exports say how their triangles were sized.
- Fixes from the 1.2 QA round (two reviews, 45 problems, all fixed): painting sizes drops the last remesh, so Export can't write a stale one; a stretched remesh draws the sharp edges the engine kept and counts a triangle thin only if it is thin both as it is and squeezed back; Finer past the finest records nothing; the engine stops at 3 million points while splitting, before the browser runs out of memory; the Gap legend is a bar under the view buttons and a tap reads a gap; the docs say which faces a stretch reaches and how far Graded follows curves.
- **CAD face borders works again.** Since 1.0, when the engine moved to its own worker so Stop keeps your work, the CAD face numbers weren't passed to it, so the switch did nothing.

## 1.1.0 2026-11-30

Work to numbers, and remesh fine on CAD slivers.

- **Type the Triangle size**, in mm, beside the slider. **Count** switches the field to a number of triangles and works out the size that makes about that many. Under the slider, an estimate of the triangles the remesh will make, against the 30,000 where Growth Studio slows: within 15 % on all 21 test remeshes it was fitted on (seven models at three sizes, Sharp edges on), rougher with Sharp edges off, and kept faces counted exactly. Typing 30,000 on the flower pot gave 4.6 mm and 28,938 triangles.
- **Units for STL and OBJ.** Neither format says its units; choose mm, cm, m or inch in the model card. The file is scaled to mm and cleaned again, as if it had been opened that way (Clean's gap tolerance is in mm, so cleaning a model read too small first would join real detail). Undoable, and recorded as the recipe's first step. A model under 5 mm across is offered every likely unit ("Is it in cm or inch?"); one over 2 m is told to check its export.
- **Split long triangles first**, a new Keep switch. CAD exports of revolved shapes come as long slivers that made the remesh run away below a few millimetres: Gil's flower pot couldn't go under 4 mm. It now remeshes at 3.5 mm (54,378 triangles) and 3.0 mm (69,938, only 19 of them crossing). When a remesh runs away the switch turns on by itself and the remesh runs again, so it just works, slower the first time. Off by default, since on the compost box it makes more triangles cross (74 against 26).
- **Next steps in the dock.** After a remesh: Select flagged, Send to Growth Studio and an Export menu, beside Remesh.
- **A shorter model card**: badges for what Clean found, with the full sentence in their tooltip.
- Fixes from the 1.1 QA round: a model several metres across no longer breaks the checks (their lookup grid now scales with the model); the size field takes a decimal comma (4,5 mm) and Escape leaves it as it was; the estimate counts kept faces exactly and says when it is rougher (Sharp edges off); Split long triangles first turns off again for the next model, and the status says while it retries; the Export menu closes on a click outside or Tab out and moves with the arrow keys; the Growth Studio panel shows the remesh's split length; a Stop that restarts the worker keeps the units; splitting skips CAD faces with no height.
- The plan's needle collapse was dropped after measuring: the pot's thin triangles aren't short needles but slivers up to 105 mm long and 1.2–3.6 mm wide, which collapsing can't fix and splitting does.

## 1.0.0 2026-11-30

Remesh Studio 1.0: every part of the v1 plan, after a full QA round (functionality and real use, developer and code review, UI/UX, product design, and a mesh-processing expert checking every claim).

- **Flagged counts are right.** Since 0.1.0 the count added the triangles that face away and those too far off, so one that was both counted twice: the flower pot showed 199 flagged, not 197. Each triangle now counts once.
- **Triangles that cross each other are flagged.** Growth Studio won't grow a surface that crosses itself, and the check didn't look for it. On the flower pot at 5.3 mm, 87 triangles cross at the saucer's fine steps, now flagged and named in the status. Keeping those faces reduces them (to 55) but doesn't clear them, and a smaller size doesn't either, so the status says so.
- **Stop keeps your work.** The engine runs in a worker of its own, so Stop ends only the remesh: the model, its edits and its undo history stay. Before, Stop cleared the undo history.
- **A runaway remesh stops within seconds.** Below about 4 mm, the flower pot's long, thin CAD triangles made the remesh add points for about 4 minutes before it failed. It now stops at the third pass, about 30 s in, and says why.
- **Keeping every face is refused.** pmp locks kept points only when some point is free, so with everything kept it remeshed the "kept" surface freely. A too small Triangle size is refused before kept edges are split, recipes keep to the slider's sizes, and an engine out of memory says so plainly.
- **Cells follow Sharp edges** (with it off they split only at rims), ignore faces with no area, and Export cells writes exactly the cells the Cells view shows, with the right count in the status.
- **Keyboard and screen readers.** Unavailable buttons can be reached with Tab, and their tooltips say why (busy, nothing selected, Sharp edges off, the Edit tab). Dotted terms take focus, unsaved dots are announced, and sliders read their value in mm.
- **Steadier controls.** The Section slider keeps up with fast key presses, Section cuts both halves of Compare, Space remeshes after a mouse click, the controls show a recipe's remesh settings after it runs, G does nothing in the Edit tab, and selections aren't drawn over Quality colours there.
- **Easier to read:** four status lines on narrower windows, larger touch targets and sliders, the Section's 10 mm label larger and darker, legend swatches in forced colours, and "Cleaned when opened".
- Words corrected after the expert check: cells are the dual through the triangles' centres (not the barycentric dual, whose cells also pass through edge midpoints), and kept edges are split longest first across the model, not by strict longest-edge bisection.

## 0.6.0 2026-11-30

Voronoi cells.

- **Cells view** (V) draws each point's cell: the polygon through the centres of its triangles, the dual mesh through the triangles' centres. On an even remesh they look like an even Voronoi pattern. A rim closes its cells along the rim, so the outline is kept, and a sharp edge splits the cells on it, one per side, so cells stop at the edge, like Voronoi Studio's veins.
- **Export cells (OBJ)** in the Send tab writes them at real size, one polygon per cell, as a pattern for later tools. On Gil's vase base at 4 mm: 3,349 cells, tiling the surface, with the walls along the rim adding up to its 282.7 mm.
- They are not exact Voronoi cells (walls not equidistant between points, and straight between triangle centres, so slightly off the surface where it bends); exact cells come later.

## 0.5.0 2026-11-30

Keep as it is works beside long CAD faces.

- **Kept faces no longer stop the faces around them from being remeshed.** Before a remesh, every edge longer than the Triangle size that touches a kept face is split along itself, with the faces on both sides. The kept surface stays exactly where it was; only its triangles get smaller, so the triangles beside it can be even. On a 40 × 30 × 20 mm STEP prism with its top kept, at 1.7 mm: 10,038 triangles, every edge 0.6–1.9 mm, 0 % thin. Before, 2,240 triangles with wall edges up to 45 mm, since the engine locks every edge that touches a kept point and each wall edge reached a kept corner.
- On Gil's flower pot, keeping the faces under the flagged triangles now cuts the flags further than before. (The counts printed here, 199 to 89, added two overlapping tallies; 1.0.0 counts each triangle once.)
- CAD needles, triangles with a corner under 10°, are left unsplit: splitting one along its length only makes more needles, which on the pot made five times the flags.
- The check no longer flags triangles that are all kept: they are the original surface, and CAD needles' noisy normals made some look turned away.
- A remesh with kept faces takes longer, since the engine follows the finer kept surface: 4.3 s on the prism, 7.3 s on the pot.
- A closed model with no wall under 10 mm says so, instead of "One sheet".

## 0.4.2 2026-11-30

- The third-party notices include the MIT licence of @react-three/fiber, which ships without a licence file; 0.4.1 listed it with the build machine's folder instead.

## 0.4.1 2026-11-30

Fixes from three QA rounds (functionality, developer, UI/UX) and a content-expert fact check.

- **Delete and opening files no longer fail on pinched points.** Where faces meet only at a point, as two squares touching at a corner, Clean and Delete stopped with "Cannot read properties of undefined"; on the sample, 13 of 30 small brush deletes failed this way. Now the point gets a copy per fan of faces. A failed edit no longer leaves an undo step behind, and Delete refuses to remove every face.
- **Recipes are checked before they run.** A hand-edited recipe with a string for the Triangle size, a step without picks, or a pick without its point is refused with the step's number; before, some ran and broke Export or Send later. A run is now one undo step, and **Stop** (Space) stops a run as it stops a remesh. **Run the rest** says which step it left for you.
- **A Triangle size too small for the browser is refused** at once, with the number of triangles it would make, instead of the engine running out of memory.
- **Send to Growth Studio reaches one tab.** With two Growth Studio tabs open, both opened the mesh; now only the tab that answered last does, and it acknowledges at once. A tab that closed is noticed, and a double click opens one new tab, not two. Growth Studio 0.19.1 checks for unsaved work when the mesh arrives, not when it started waiting, and a mesh sent earlier never replaces one sent later.
- **Brush** always takes the face under the pointer, even a large CAD face whose corners are out of reach. `]` stops at the slider's largest size.
- **Opening a file after a remesh asks once**, not twice. Select flagged works after Stop.
- **Easier to read and use:** Esc closes dialogs; the help dialog scrolls on small phones; dark-mode buttons, the red Delete and Discard, the quick start and the Section labels reach 4.5:1 contrast; a solid focus ring; errors in the status line show in red; switches are 28 px tall and look unavailable when they are; Windows High Contrast keeps switches and the selected state visible; the triangle chart fits its panel; units stay beside their numbers; the view leaves room for the panels; T and Delete work only in the Edit tab, so a stray key can't throw a remesh away.
- **Clearer words.** "Rims in place" is now **Rim corners**, since rim points stay on the rim either way; "Remesh it" is **Stop keeping**; "Open STL, OBJ or STEP" is **Open file**. The sharp-loop hint names the angle it counted at, the status no longer says "Nothing thin left" when some are, and counts of one read right.
- **Licences.** The site now ships `THIRD-PARTY-NOTICES.txt` with the full licence text of every bundled package, and pmp-library's full copyright lines. The STEP reader's LGPL source archives are on this release and were added to 0.3.1 and 0.4.0, which lacked them.
- The README's explanations were checked against the sources and corrected: how the thin-wall guard chooses a face, what the 0.3 mm check measures, the STEP tessellation limits, the point cap, and "same origin" for sending.

## 0.4.0 2026-11-30

Send meshes straight to Growth Studio.

- **Send to Growth Studio**, in the Send tab, opens the mesh in Growth Studio 0.19.0 without a file: in a Growth Studio tab already open, which asks before replacing its unsaved work, or in a new tab. Before, you exported an STL and uploaded it there. Tested in Chrome and Safari 27.
- A remeshed mesh goes with its split length. Growth Studio then sets Remesh edge length to it on an open surface, and leaves its flat areas as they are: the sample vase at 4 mm opens with all 6,104 triangles, 1 edge split and 2 flipped.
- The OBJ export's first line, which names the split length, now opens the same way in Growth Studio's Upload STL or OBJ.

## 0.3.1 2026-11-30

- The engine tests get 30 s each, so they pass on GitHub's slower machines too. Nothing in the app changed.

## 0.3.0 2026-11-30

Open STEP files, and run your steps again when the CAD file changes.

- **Open STEP.** STEP files open straight from CAD, converted to millimetres, with every triangle remembering its CAD face. Gil's three STEP files read in 0.2–0.4 s. The 7.6 MB reader loads only the first time a STEP file is opened. Before, a STEP file had to be exported to STL first.
- **CAD face tool** (C) in Edit: one click picks a whole face as designed, such as a box's top.
- **CAD face borders**, a Keep switch for STEP files, keeps borders between CAD faces as lines of edges even where they bend less than the sharp-edge angle. It is off by default, because on Gil's files it only added thin triangles where smooth faces meet.
- **Recipes.** Edits and the remesh are recorded as steps. **Save recipe** (⌘S) writes them to a `.remesh.json` file; **Run recipe** runs them again on the open model, such as the next version of the STEP file. CAD faces and flat areas are found again by their shape, so a changed or renumbered file still works. A brush pick on a changed file stops the run and says to pick again; **Run the rest** carries on.
- **Sharper lines next to corners.** 0.2.0 locked every new edge that reached a locked point, corners included, so sharp lines and rims beside a corner kept edges up to 10 mm long at a 4 mm size. Now only edges to kept faces are locked, and kinks in a sharp line are locked like corners.
- **Fixed a false stop** on CAD files with long slivers: the runaway safety net counted points in the middle of splitting, when they peak, and stopped Gil's compost box at 9.6 mm. It now counts after each pass; the box finishes in 5.8 s.
- Singular counts read right ("1 face selected").

## 0.2.0 2026-11-30

Edit before you remesh, and look closer at the result.

- **Edit tab.** Pick faces with **Brush** or **Flat area**, then **Grow**, **Shrink**, **Invert** or **Clear** the selection. **Delete** removes them; **Open the top** removes the highest flat area facing up in one click, which opens a closed CAD pot: on Gil's flower pot it took 196 faces, 9.03 cm², and left the two rims. Before, the only way to open a model was in CAD.
- **Keep as it is** marks faces the remesh leaves exactly as they were, in purple; **Remesh it** unmarks them. **Undo** and **Redo** go back up to 50 edits.
- **Select flagged** in the Check card picks the model's faces under the flagged triangles, ready to keep or delete. The card also gives the model's **thinnest wall** (1.00 mm on the pot).
- **Compare** splits the view: as opened on the left, remeshed on the right, one camera, a divider to drag.
- **Section** cuts the model across at a point you choose and draws the cut at real size, with flagged spots in red and a 10 mm bar.
- **Fixed a hang**: keeping faces beside long CAD triangles made the remesh add points without end. The engine now locks the new edges it makes to kept points, and stops any remesh that grows far past what an even mesh needs, with a message.
- New shortcuts: O, B, F, T, Delete, [ and ], ⌘Z and ⇧⌘Z.

## 0.1.0 2026-11-30

The first version: open, clean, remesh and export.

- **Open STL or OBJ** in millimetres, by the button or by dropping a file on the window, or try the built-in sample vase. A file that can't be read says why, and the current model stays.
- **Clean** runs on opening. It welds repeated corners and closes hairline gaps narrower than 0.05 mm. It separates closed bodies that touch along an edge, and turns faces to agree (outward on a closed shape). The model card says what it did.
- **Even remesh** at a Triangle size in mm, the same length Growth Studio splits at. Sharp edges over 30° and open rims stay where they were, rim corners and kinks included. On Gil's raw CAD vase base, 49 % thin triangles became 0 %, and the 282.7 mm rim stayed exactly in place.
- **Thin walls kept apart.** The engine won't put a point on a wall's far face. A check flags any triangle that still reaches across a wall, or misses a detail finer than the triangles.
- **Progress and Stop.** Remesh runs in the background, pass by pass. Stop puts the mesh back as it was.
- **Shaded, Triangles and Quality views**, and **Original** to compare. The right panel shows the numbers before and after, a chart of triangle shapes, and how the mesh fits Growth Studio.
- **Export STL or OBJ** at real size. The OBJ's first line names its split length for Growth Studio.
- Tooltips on every control, a quick start, a shortcuts dialog, light and dark, and tablet and phone layouts.
