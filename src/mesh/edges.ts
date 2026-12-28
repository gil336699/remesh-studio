// Which faces share each edge, held in flat arrays. It reads as the Map of lists it replaces did (key, then the faces,
// in the order the edges are first met), so sums and outputs taken from it keep the same order and the same bits. That
// Map made a list per edge: over a gigabyte of small objects on a model of 1.5 million triangles, several times over
// while one opened, which the tab often still held when the remesh began.
export class EdgeFaces {
  size = 0
  open = 0       // edges with one face
  crowded = 0    // edges with more than two
  private lo: Uint32Array; private hi: Uint32Array; private one: Int32Array; private two: Int32Array
  private more = new Map<number, number[]>()   // all the faces of a crowded edge
  private slots: Int32Array; private mask: number

  constructor(indices: ArrayLike<number>, private n: number) {
    const F = indices.length / 3
    // A closed mesh has 1.5 edges a triangle; an open one more, and then the arrays grow.
    const room = Math.max(16, Math.ceil(F * 1.5))
    this.lo = new Uint32Array(room); this.hi = new Uint32Array(room); this.one = new Int32Array(room); this.two = new Int32Array(room)
    let slots = 32
    while (slots < room * 2) slots *= 2
    this.slots = new Int32Array(slots); this.mask = slots - 1
    for (let f = 0; f < F; f++) for (let k = 0; k < 3; k++) {
      const a = indices[f * 3 + k], b = indices[f * 3 + (k + 1) % 3]
      this.add(a < b ? a : b, a < b ? b : a, f)
    }
  }

  // Where an edge is in slots, or the free slot where it would go. A slot holds the edge's number plus 1; 0 is free.
  private slot(a: number, b: number) {
    let s = Math.imul(Math.imul(a, 0x9e3779b1) ^ b, 0x85ebca6b)
    s = (s ^ s >>> 15) & this.mask
    for (let e = this.slots[s]; e && (this.lo[e - 1] !== a || this.hi[e - 1] !== b); e = this.slots[s]) s = s + 1 & this.mask
    return s
  }

  private add(a: number, b: number, f: number) {
    let s = this.slot(a, b)
    const e = this.slots[s] - 1
    if (e < 0) {
      if (this.size === this.lo.length) { this.grow(); s = this.slot(a, b) }
      const i = this.size++
      this.lo[i] = a; this.hi[i] = b; this.one[i] = f; this.two[i] = -1; this.slots[s] = i + 1
      this.open++
    } else if (this.two[e] < 0) { this.two[e] = f; this.open-- }
    else {
      const list = this.more.get(e)
      if (list) list.push(f); else { this.more.set(e, [this.one[e], this.two[e], f]); this.crowded++ }
    }
  }

  private grow() {
    const wider = <T extends Uint32Array | Int32Array>(old: T, out: T) => { out.set(old); return out }
    const room = this.lo.length * 2
    this.lo = wider(this.lo, new Uint32Array(room)); this.hi = wider(this.hi, new Uint32Array(room))
    this.one = wider(this.one, new Int32Array(room)); this.two = wider(this.two, new Int32Array(room))
    this.slots = new Int32Array(this.slots.length * 2); this.mask = this.slots.length - 1
    for (let i = 0; i < this.size; i++) this.slots[this.slot(this.lo[i], this.hi[i])] = i + 1
  }

  private list(e: number): number[] {
    return this.two[e] < 0 ? [this.one[e]] : this.more.get(e) ?? [this.one[e], this.two[e]]
  }

  // The faces on an edge, by its key (edgeKey in types.ts).
  get(key: number): number[] | undefined {
    const e = this.slots[this.slot(Math.floor(key / this.n), key % this.n)] - 1
    return e < 0 ? undefined : this.list(e)
  }
  // Whether the edge between two points has exactly one face.
  isOpen(a: number, b: number) {
    const e = this.slots[this.slot(a < b ? a : b, a < b ? b : a)] - 1
    return e >= 0 && this.two[e] < 0
  }
  *values(): Generator<number[]> { for (let e = 0; e < this.size; e++) yield this.list(e) }
  *[Symbol.iterator](): Generator<[number, number[]]> { for (let e = 0; e < this.size; e++) yield [this.lo[e] * this.n + this.hi[e], this.list(e)] }
}
