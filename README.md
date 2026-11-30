# Remesh Studio

Remesh Studio is a browser app that prepares meshes for [Growth Studio](https://gil336699.github.io/growth-studio/) and for printing. Open an STL or OBJ, and it cleans the mesh, then rebuilds the triangles evenly at a size you choose in millimetres. Sharp edges and open rims stay where they were designed, and a check flags any triangle that reaches across a thin wall. Export STL or OBJ and grow it in Growth Studio. It replaces the remesh step done in Fusion before growing.

**Use it online:** https://gil336699.github.io/remesh-studio/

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
- **Left panel.** The model card: its size, whether it is open or closed, and what Clean did when it opened. **Open STL or OBJ** and **Sample**. Then three steps as tabs: **Edit** (coming in 0.2.0), **Remesh** and **Send**.
- **Top of the 3D view.** **Shaded**, **Triangles** and **Quality** views; **Original** shows the model as opened; **Frame** turns the view back.
- **Bottom.** **Remesh** (Space), its progress and **Stop**, and the status.
- **Right panel.** **Mesh**: the numbers before and after, and a chart of the smallest angle in each triangle. **Growth Studio**: the split length, the range Growth Studio allows for this model, and the triangle count against the 30,000 where Growth Studio slows down.

On tablets the 3D view sits on top with the panels below; on phones everything is in one column.

## Help in the app

- Hover any control, or reach it with Tab, to see what it does, with its shortcut. Unavailable controls say why.
- Terms with a dotted underline explain themselves on hover.
- A three-step quick start shows on the first visit; reopen it from **?**.

## Workflow

1. **Open** an STL (binary or ASCII) or OBJ. Neither format has units, so numbers are read as millimetres. Drop a file on the window, or try the sample.
2. **Clean** runs by itself: corners that repeat are welded; hairline gaps narrower than 0.05 mm are closed; closed bodies that touch along an edge are separated; faces are turned to agree, and outward on a closed shape. The model card says what it did.
3. **Remesh** at a **Triangle size** in mm, keeping **Sharp edges** (bending more than 30° by default) and **Rims in place**.
4. **Check** the result: thin triangles show light orange in Quality, flagged triangles dark red, and the right panel gives the numbers.
5. **Send**: **Export STL** or **Export OBJ**, at real size, and open it in Growth Studio with Upload STL.

The app asks before opening another model would discard a remesh you haven't exported.

## Remesh settings

| Setting | Effect |
| --- | --- |
| Triangle size | The longest edge you want. It is also the length at which Growth Studio splits an edge as it grows. The engine aims at ¾ of it, because it splits any edge longer than 4/3 of its aim, so no edge comes out much longer and Growth Studio has almost nothing to split again: 0.1 % of edges on Gil's vase base, against 19 % if both used the same length. The hint gives the range Growth Studio allows for the model: 0.05 to 0.25 of its radius. |
| Sharp edges, Bending more than | Edges that bend more than the angle stay as lines of edges. Points slide only along them; where lines meet, and where one line kinks, points are fixed. 10° to 60°, 30° by default, as in Growth Studio. |
| Rims in place | Rim points never move: points are only added or removed along the rim, and rim corners are fixed. |
| Even | One size everywhere, what Growth Studio grows best from. Graded and Stretched come later. |

## Shortcuts

| Key | Action |
| --- | --- |
| Space | Remesh, or Stop while it runs |
| V | Next view: Shaded, Triangles, Quality |
| G | Original on or off |
| ? | Shortcuts |
| Esc | Close a dialog |

## How it works

The remesh is pmp-library's even remesh (Botsch and Kobbelt 2004), compiled to WebAssembly and run in a background worker. Each of its ten passes splits long edges, collapses short ones, flips edges toward six per point, and smooths the points along the surface, then puts every point back onto the original surface.

That last step takes the nearest place on the original in a straight line. On a wall thinner than the triangles, the nearest place can be the wall's other face, and triangles then bridge the wall: on Gil's flower pot, with a 1.2 mm wall, 2,156 triangles ended up off the surface. Remesh Studio patches pmp so a point only goes to a face that points the same way, and only when that face is at most half the aim farther than the nearest one, so a point can never jump far. With the patch, 18 were left on that pot, all at its saucer's 1–2 mm steps, which are finer than the triangles. After every remesh a check flags such triangles: those facing away from the original face nearest them, or whose centre sits farther from the original than 0.3 mm or 5 % of the Triangle size.

Stop ends the worker and starts a new one with the mesh as it was. The same file and settings always give the same mesh.

## Known limits

Measured in the Code tab's browser (Chromium) on an M1 Max, 30 November 2026:

| Model | Triangle size | Before | After | Time |
| --- | --- | --- | --- | --- |
| Sample vase (built in) | 4.0 mm | 1,368 triangles, 16 % thin | 6,104 triangles, 0 % thin | 0.2 s |
| Gil's vase base, raw CAD export, 90 mm, open | 4.0 mm | 4,701 triangles, edges 1.1–54 mm, 49 % thin | 6,299 triangles, edges 1.7–4.6 mm, 0 % thin; rim and both sharp loops kept; farthest apart 0.04 mm | 1.2 s |
| Gil's flower pot, closed, 120 mm, 1.2 mm wall | 5.3 mm | 6,882 triangles, 36 % thin | 21,914 triangles, 3 % thin; 199 flagged at the saucer's steps | 7.0 s, plus 2.5 s for the checks |

- Details finer than the Triangle size, such as the pot's 1–2 mm saucer steps, are flagged but not fixed. A smaller size doesn't reliably fix them; **Keep as it is**, in 0.2.0, will leave such parts as they were.
- STEP files, deleting faces, recipes, Voronoi cells and sending straight to Growth Studio come in later versions, as set out in the v1 plan.
- Growth Studio 0.18.1 opens STL only, and rebuilds exactly flat areas of 8 or more faces with its own grid, which redoes a remeshed flat bottom. Growth Studio 0.19.0 is planned to read Remesh Studio's OBJ and leave such areas alone.
- Open files are limited to 200 MB. Large models take seconds: time grows with the number of new triangles.

## Development

```bash
npm run lint
npm test
npm run build
npm run wasm   # rebuilds src/engine/remesh.wasm; needs Emscripten
```

- `src/App.tsx`: the workspace and its state.
- `src/components/`: the 3D view, histogram, tabs, tooltip layer and dialogs.
- `src/mesh/`: the engine, free of React: reading files (`read.ts`), Clean (`clean.ts`, with Growth Studio's `meshCheck.ts`), the remesh binding (`remesh.ts`), numbers and checks (`quality.ts`), exports (`export.ts`) and the sample shapes (`samples.ts`).
- `src/worker/`: the mesh worker and its messages.
- `src/engine/`: the built WebAssembly engine. `engine/` holds its C++ wrapper (`remesh.cpp`), the patch to pmp-library (`pmp-remesh.patch`) and the build script.

## License

Remesh Studio is released under the [MIT License](LICENSE). It includes pmp-library (MIT) and Eigen (MPL-2.0, unmodified headers) in its engine, and three.js, React and the pmndrs libraries (MIT); see [THIRD-PARTY-NOTICES.txt](public/THIRD-PARTY-NOTICES.txt).
