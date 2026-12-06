// Remesh Studio's engine: pmp-library's even remesh (MIT), patched with the thin-wall guard, behind a small C API
// for WebAssembly. The worker copies a mesh in, calls rs_remesh, and copies the result out.
//
// What this adds around pmp's uniform_remeshing:
// - Sharp edges: detect_features at the given angle. Points on a sharp line slide along it; pmp locks the points
//   where lines meet. A kink inside a single line is not locked by pmp, so it is marked v:corner, which the patch
//   locks the same way: the point stays and its edges can still split.
// - Rim corners: points the caller marks as corners get v:feature with no feature edge, which pmp locks without
//   locking their edges, so the rim can still re-space; a rim corner on a sharp line is marked v:corner.
// - CAD face borders: given a CAD face number per triangle (from a STEP file), edges between two different CAD faces
//   become sharp edges too, even where the faces meet flat.
// - Keep as it is: marked points are locked through pmp's v:selected (every unselected point is locked, with its
//   edges), and marked v:kept so the patch also locks new edges to them.
// - Rims: rim points slide along the model's own rim to even spacing, staying on it exactly (the patch's slide_rims);
//   rs_rims(0) keeps them where they are for the next call, as pmp alone does.
// - Locked points are put back exactly afterwards, since pmp's last clean-up (remove_caps) can move them.
// - Progress after each pass, through Module.onProgress. Stop is the page ending the worker.
#include <pmp/surface_mesh.h>
#include <pmp/algorithms/features.h>
#include <pmp/algorithms/remeshing.h>
#include <emscripten.h>
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <string>
#include <vector>

namespace pmp {
extern bool pmp_remesh_facing_guard;
extern void (*pmp_remesh_progress)(unsigned int pass, unsigned int passes);
extern size_t pmp_remesh_max_vertices;
extern size_t pmp_remesh_pass_max_vertices;
extern bool pmp_remesh_capped;
extern bool pmp_remesh_slide_rims;
}

using namespace pmp;

EM_JS(void, js_progress, (int pass, int passes, int points), {
    if (Module.onProgress) Module.onProgress(pass, passes, points);
});

// The mesh being remeshed, so progress can say how many points it has after each pass.
static SurfaceMesh* remeshing = nullptr;
static void on_progress(unsigned int pass, unsigned int passes) { js_progress((int)pass, (int)passes, remeshing ? (int)remeshing->n_vertices() : 0); }

static std::vector<double> out_positions;
static std::vector<uint32_t> out_indices;
static std::vector<int32_t> out_source;
// The result's sharp edges as the engine kept them, pairs of result points: a stretched remesh draws these, since its
// long triangles meet at angles that would read as sharp.
static std::vector<uint32_t> out_feature_edges;
static std::string last_error;
static int out_features = 0;
static int out_borders = 0;

// Graded remesh, set by rs_graded before rs_remesh and cleared after it: pmp's adaptive remesh between the smallest
// and largest edge length (aims, as for the even remesh), following curves within the error, with an optional size
// factor per point (painted; 1 is none).
static bool graded = false;
static double graded_min = 0, graded_max = 0, graded_error = 0;
static const double* graded_factor = nullptr;

// Sharp edges given by the caller, set by rs_features for the next rs_remesh only: pairs of point indices, used instead
// of finding them by angle (a stretched remesh finds them on the model before it is squeezed).
static const uint32_t* given_features = nullptr;
static int given_feature_count = 0;

// Rim points slide along the rim (1) or stay where they are (0), set by rs_rims for the next rs_remesh only.
static bool slide_rims = true;

extern "C" {

// Rim points slide along the rim in the next rs_remesh (1, as always without this call) or stay where they are (0).
EMSCRIPTEN_KEEPALIVE void rs_rims(int slide)
{
    slide_rims = slide != 0;
}

// Gives the next rs_remesh its sharp edges: n pairs of point indices. The caller keeps pairs alive until rs_remesh ends.
EMSCRIPTEN_KEEPALIVE void rs_features(const uint32_t* pairs, int n)
{
    given_features = pairs, given_feature_count = n;
}

// Makes the next rs_remesh graded. factor: one per point, or null. The caller keeps factor alive until rs_remesh ends.
EMSCRIPTEN_KEEPALIVE void rs_graded(double min_aim, double max_aim, double error, const double* factor)
{
    graded = true, graded_min = min_aim, graded_max = max_aim, graded_error = error, graded_factor = factor;
}

// lock: one byte per point. Bit 1: keep as it is. Bit 2: a rim corner.
// cad: one CAD face number per triangle (−1 for none), or null to ignore CAD face borders.
// Returns 0 on success; otherwise 1 (bad input), 2 (bad surface), 3 (the remesh failed), 4 (it grew past max_vertices
// after a pass, or past 8 times that while splitting: a safety net against runaway splitting). rs_error explains.
EMSCRIPTEN_KEEPALIVE int rs_remesh(const double* pos, int nv, const uint32_t* idx, int nf, const uint8_t* lock,
                                   double sharp_deg, double aim, int iterations, int guard, int max_vertices,
                                   const int32_t* cad)
{
    out_positions.clear();
    out_indices.clear();
    out_source.clear();
    out_feature_edges.clear();
    last_error.clear();
    out_features = 0;
    out_borders = 0;
    // Graded applies to this call only, whatever happens.
    const bool is_graded = graded;
    graded = false;
    const uint32_t* features = given_features;
    const int feature_count = given_feature_count;
    given_features = nullptr, given_feature_count = 0;
    pmp_remesh_slide_rims = slide_rims;
    slide_rims = true;
    if (nv < 3 || nf < 1 || !(aim > 0))
    {
        last_error = "There is no surface to remesh.";
        return 1;
    }
    SurfaceMesh mesh;
    auto id = mesh.add_vertex_property<int>("v:id", -1);
    std::vector<Vertex> vs(nv);
    for (int i = 0; i < nv; ++i)
    {
        vs[i] = mesh.add_vertex(Point(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]));
        id[vs[i]] = i;
    }
    try
    {
        for (int f = 0; f < nf; ++f)
            mesh.add_triangle(vs[idx[3 * f]], vs[idx[3 * f + 1]], vs[idx[3 * f + 2]]);
    }
    catch (const std::exception& e)
    {
        last_error = std::string("The surface has an edge or point shared in a way it can't use: ") + e.what();
        return 2;
    }

    std::vector<bool> locked(nv, false);  // kept, or a corner: put back exactly afterwards
    std::vector<bool> kept(nv, false);
    bool any_keep = false;
    if (features)
    {
        auto vf = mesh.vertex_property<bool>("v:feature", false);
        auto ef = mesh.edge_property<bool>("e:feature", false);
        for (int k = 0; k < feature_count; ++k)
        {
            const uint32_t a = features[2 * k], b = features[2 * k + 1];
            if ((int)a >= nv || (int)b >= nv)
                continue;
            const Edge e = mesh.find_edge(vs[a], vs[b]);
            if (!e.is_valid())
                continue;
            if (mesh.is_boundary(e) || ef[e])
                continue;
            ef[e] = true, vf[vs[a]] = true, vf[vs[b]] = true;
            ++out_features;
        }
    }
    else if (sharp_deg > 0)
        out_features = (int)detect_features(mesh, (Scalar)sharp_deg);
    auto vfeature = mesh.vertex_property<bool>("v:feature", false);
    auto efeature = mesh.edge_property<bool>("e:feature", false);
    auto vcorner = mesh.vertex_property<bool>("v:corner", false);
    if (cad)
    {
        // Triangles were added in order, so face i is triangle i.
        for (auto e : mesh.edges())
        {
            if (mesh.is_boundary(e))
                continue;
            const int a = cad[mesh.face(mesh.halfedge(e, 0)).idx()], b = cad[mesh.face(mesh.halfedge(e, 1)).idx()];
            if (a >= 0 && b >= 0 && a != b)
            {
                if (!efeature[e])
                    ++out_borders;
                efeature[e] = true;
                vfeature[mesh.vertex(e, 0)] = true;
                vfeature[mesh.vertex(e, 1)] = true;
            }
        }
    }
    // A kink turns a sharp line by more than the sharp-edge angle (30° when only CAD borders are kept).
    const double kink_deg = sharp_deg > 0 ? sharp_deg : 30.0;
    const double cos_limit = std::cos(kink_deg * M_PI / 180.0);
    for (auto v : mesh.vertices())
    {
        const int i = id[v];
        if (lock[i] & 1)
        {
            locked[i] = kept[i] = true;
            any_keep = true;
        }
        // Count this point's sharp edges; with exactly two, check for a kink.
        std::vector<Point> dirs;
        for (auto h : mesh.halfedges(v))
            if (efeature[mesh.edge(h)])
                dirs.push_back(normalize(mesh.position(mesh.to_vertex(h)) - mesh.position(v)));
        if (lock[i] & 2)
        {
            if (dirs.empty())
                vfeature[v] = true;  // pmp locks a feature point with no feature edges
            else
                vcorner[v] = true;
            locked[i] = true;
        }
        if (!features && (sharp_deg > 0 || cad) && dirs.size() == 2)
        {
            // A straight line has its two directions opposite (dot -1); a kink turns it away from that.
            if (-dot(dirs[0], dirs[1]) < cos_limit)
                vcorner[v] = true, locked[i] = true;
        }
    }
    if (any_keep)
    {
        auto sel = mesh.vertex_property<bool>("v:selected", false);
        auto vkept = mesh.vertex_property<bool>("v:kept", false);
        for (auto v : mesh.vertices())
            sel[v] = !kept[id[v]], vkept[v] = kept[id[v]];
    }

    pmp_remesh_facing_guard = guard != 0;
    pmp_remesh_pass_max_vertices = max_vertices > 0 ? (size_t)max_vertices : 0;
    // While splitting, 8 times the cap, but never past 3 million points, about what fits in the 2 GB the engine may use:
    // past that the browser would run out of memory before the cap's message.
    pmp_remesh_max_vertices = max_vertices > 0 ? std::min<size_t>((size_t)max_vertices * 8, 3000000) : 0;
    pmp_remesh_capped = false;
    pmp_remesh_progress = on_progress;
    remeshing = &mesh;
    try
    {
        if (is_graded)
        {
            if (graded_factor)
            {
                auto vf = mesh.add_vertex_property<Scalar>("v:size_factor", 1.0);
                for (auto v : mesh.vertices())
                    vf[v] = graded_factor[id[v]] > 0 ? (Scalar)graded_factor[id[v]] : 1.0;
            }
            adaptive_remeshing(mesh, (Scalar)graded_min, (Scalar)graded_max, (Scalar)graded_error, (unsigned)iterations, true);
        }
        else
            uniform_remeshing(mesh, (Scalar)aim, (unsigned)iterations, true);
    }
    catch (const std::exception& e)
    {
        pmp_remesh_progress = nullptr;
    remeshing = nullptr;
        last_error = std::string("The remesh failed: ") + e.what();
        return 3;
    }
    pmp_remesh_progress = nullptr;
    remeshing = nullptr;
    if (pmp_remesh_capped)
    {
        last_error = "The remesh kept adding points, far past the " + std::to_string(max_vertices) + " this model should need at most, and was stopped. Try a larger Triangle size, or keep fewer faces.";
        return 4;
    }
    mesh.garbage_collection();

    auto id2 = mesh.get_vertex_property<int>("v:id");
    out_positions.reserve(mesh.n_vertices() * 3);
    out_source.reserve(mesh.n_vertices());
    for (auto v : mesh.vertices())
    {
        const int src = id2 ? id2[v] : -1;
        Point p = mesh.position(v);
        if (src >= 0 && locked[src])
            p = Point(pos[3 * src], pos[3 * src + 1], pos[3 * src + 2]);
        out_positions.push_back(p[0]);
        out_positions.push_back(p[1]);
        out_positions.push_back(p[2]);
        out_source.push_back(src);
    }
    for (auto f : mesh.faces())
        for (auto v : mesh.vertices(f))
            out_indices.push_back(v.idx());
    auto ef = mesh.get_edge_property<bool>("e:feature");
    if (ef)
        for (auto e : mesh.edges())
            if (ef[e])
                out_feature_edges.push_back(mesh.vertex(e, 0).idx()), out_feature_edges.push_back(mesh.vertex(e, 1).idx());
    return 0;
}

EMSCRIPTEN_KEEPALIVE int rs_vertex_count() { return (int)out_source.size(); }
EMSCRIPTEN_KEEPALIVE int rs_face_count() { return (int)(out_indices.size() / 3); }
EMSCRIPTEN_KEEPALIVE const double* rs_positions() { return out_positions.data(); }
EMSCRIPTEN_KEEPALIVE const uint32_t* rs_indices() { return out_indices.data(); }
EMSCRIPTEN_KEEPALIVE const int32_t* rs_sources() { return out_source.data(); }
EMSCRIPTEN_KEEPALIVE int rs_result_feature_count() { return (int)(out_feature_edges.size() / 2); }
EMSCRIPTEN_KEEPALIVE const uint32_t* rs_result_features() { return out_feature_edges.data(); }
EMSCRIPTEN_KEEPALIVE int rs_feature_count() { return out_features; }
EMSCRIPTEN_KEEPALIVE int rs_border_count() { return out_borders; }
EMSCRIPTEN_KEEPALIVE const char* rs_error() { return last_error.c_str(); }

}  // extern "C"
