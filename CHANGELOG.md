# Changelog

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
