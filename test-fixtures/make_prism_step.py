"""Writes small STEP test models: a prism with flat faces, made by pushing a polygon up from z 0.

The polygon has a point in the middle of its front edge, so the front wall is two CAD faces that lie in one plane:
the border between them bends 0 degrees, and only "CAD face borders" can keep it. prism-b is prism-a made 1 mm
longer, with its faces listed in the other order (as a CAD tool may renumber faces after an edit), for running a
recipe again on a changed file. Run: python3 test-fixtures/make_prism_step.py
"""
import os

def prism_step(name, poly, height, reverse=False):
    out, n = [], [0]
    def e(text):
        n[0] += 1
        out.append(f"#{n[0]}={text};")
        return n[0]
    ctx_len = e("( LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.) )")
    ctx_ang = e("( NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.) )")
    ctx_sol = e("( NAMED_UNIT(*) SI_UNIT($,.STERADIAN.) SOLID_ANGLE_UNIT() )")
    unc = e(f"UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-07),#{ctx_len},'distance_accuracy_value','')")
    ctx = e(f"( GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#{unc})) GLOBAL_UNIT_ASSIGNED_CONTEXT((#{ctx_len},#{ctx_ang},#{ctx_sol})) REPRESENTATION_CONTEXT('','') )")
    def pt(p): return e("CARTESIAN_POINT('',(%s))" % ",".join(f"{c:.6f}" for c in p))
    def dr(d): return e("DIRECTION('',(%s))" % ",".join(f"{c:.6f}" for c in d))
    def axis(o, z, x): return e(f"AXIS2_PLACEMENT_3D('',#{pt(o)},#{dr(z)},#{dr(x)})")
    k = len(poly)
    bot = [(x, y, 0.0) for x, y in poly]
    top = [(x, y, float(height)) for x, y in poly]
    vb = [e(f"VERTEX_POINT('',#{pt(p)})") for p in bot]
    vt = [e(f"VERTEX_POINT('',#{pt(p)})") for p in top]
    def edge(va, vb_, a, b):
        d = [b[i] - a[i] for i in range(3)]
        L = sum(c * c for c in d) ** 0.5
        line = e(f"LINE('',#{pt(a)},#{e(f'VECTOR({chr(39)}{chr(39)},#{dr([c / L for c in d])},{L:.6f})')})")
        return e(f"EDGE_CURVE('',#{va},#{vb_},#{line},.T.)")
    eb = [edge(vb[i], vb[(i + 1) % k], bot[i], bot[(i + 1) % k]) for i in range(k)]
    et = [edge(vt[i], vt[(i + 1) % k], top[i], top[(i + 1) % k]) for i in range(k)]
    ev = [edge(vb[i], vt[i], bot[i], top[i]) for i in range(k)]
    def oe(c, sense): return e(f"ORIENTED_EDGE('',*,*,#{c},{'.T.' if sense else '.F.'})")
    def face(edges, origin, normal, xdir):
        loop = e("EDGE_LOOP('',(%s))" % ",".join(f"#{x}" for x in edges))
        bound = e(f"FACE_OUTER_BOUND('',#{loop},.T.)")
        plane = e(f"PLANE('',#{axis(origin, normal, xdir)})")
        return e(f"ADVANCED_FACE('',(#{bound}),#{plane},.T.)")
    faces = []
    # Bottom faces down: its loop runs clockwise seen from above. Top faces up: counter-clockwise.
    faces.append(face([oe(eb[i], False) for i in reversed(range(k))], bot[0], (0, 0, -1), (1, 0, 0)))
    faces.append(face([oe(et[i], True) for i in range(k)], top[0], (0, 0, 1), (1, 0, 0)))
    for i in range(k):
        j = (i + 1) % k
        a, b = poly[i], poly[j]
        dx, dy = b[0] - a[0], b[1] - a[1]
        L = (dx * dx + dy * dy) ** 0.5
        normal = (dy / L, -dx / L, 0.0)  # outward for a counter-clockwise polygon
        faces.append(face([oe(eb[i], True), oe(ev[j], True), oe(et[i], False), oe(ev[i], False)], bot[i], normal, (dx / L, dy / L, 0.0)))
    if reverse:
        faces.reverse()
    shell = e("CLOSED_SHELL('',(%s))" % ",".join(f"#{f}" for f in faces))
    brep = e(f"MANIFOLD_SOLID_BREP('{name}',#{shell})")
    app = e("APPLICATION_CONTEXT('automotive design')")
    e(f"APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,#{app})")
    pctx = e(f"PRODUCT_CONTEXT('',#{app},'mechanical')")
    prod = e(f"PRODUCT('{name}','{name}','',(#{pctx}))")
    pdf = e(f"PRODUCT_DEFINITION_FORMATION('','',#{prod})")
    pdc = e(f"PRODUCT_DEFINITION_CONTEXT('part definition',#{app},'design')")
    pd = e(f"PRODUCT_DEFINITION('design','',#{pdf},#{pdc})")
    pds = e(f"PRODUCT_DEFINITION_SHAPE('','',#{pd})")
    rep = e(f"ADVANCED_BREP_SHAPE_REPRESENTATION('',(#{axis((0, 0, 0), (0, 0, 1), (1, 0, 0))},#{brep}),#{ctx})")
    e(f"SHAPE_DEFINITION_REPRESENTATION(#{pds},#{rep})")
    head = ["ISO-10303-21;", "HEADER;", "FILE_DESCRIPTION(('Remesh Studio test model'),'2;1');",
            f"FILE_NAME('{name}.step','2026-11-30T00:00:00',(''),(''),'make_prism_step.py','','');",
            "FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));", "ENDSEC;", "DATA;"]
    return "\n".join(head + out + ["ENDSEC;", "END-ISO-10303-21;", ""])

here = os.path.dirname(os.path.abspath(__file__))
for name, length, reverse in [("prism-a", 40, False), ("prism-b", 41, True)]:
    poly = [(0, 0), (20, 0), (length, 0), (length, 30), (0, 30)]
    with open(os.path.join(here, f"{name}.step"), "w") as f:
        f.write(prism_step(name, poly, 20, reverse))
