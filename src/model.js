export const palette = ['#ebad72', '#d78078', '#b098dc', '#7ca8da', '#77bbae', '#a8ba83', '#b8bbc4']
export const id = () => crypto.randomUUID()
export const blank = () => ({ name: 'Untitled plan', walls: [], objects: [] })

export function example() {
  const corners = [
    [0, 0],
    [216, 0],
    [216, 108],
    [162, 108],
    [162, 156],
    [0, 156],
  ].map(([x, y]) => ({ x, y }))
  const walls = corners.map((a, i) => ({ id: id(), a, b: { ...corners[(i + 1) % corners.length] } }))
  function item(name, x, y, w, h, tint, detail, angle = 0, type = 'rect') {
    return { id: id(), type, x, y, w, h, color: palette[tint], name, angle, detail }
  }
  const objects = [
    item('Sofa', 96, 26, 84, 36, 0, 'sofa'),
    item('Side table', 31, 24, 24, 24, 4, 'round', 0, 'circle'),
    item('Coffee table', 96, 80, 48, 26, 3, 'table'),
    item('Armchair', 32, 87, 34, 36, 4, 'chair', -18),
    item('Bookcase', 201, 52, 16, 78, 2, 'shelf'),
    item('Media unit', 95, 142, 72, 16, 5, 'console'),
  ]
  return {
    plan: { name: 'Living room', walls, objects },
    library: [objects[0], objects[3], objects[2], objects[1]].map((o) => ({ ...o, id: id() })),
  }
}

const coordinate = (n) => Number.isFinite(n) && Math.abs(n) <= 1e12
const point = (p) => coordinate(p.x) && coordinate(p.y)
export function validate(plan) {
  const ids = new Set()
  function unique(o) {
    if (typeof o.id !== 'string' || !o.id || ids.has(o.id)) return false
    ids.add(o.id)
    return true
  }
  if (
    typeof plan.name !== 'string' ||
    !Array.isArray(plan.walls) ||
    !Array.isArray(plan.objects) ||
    !plan.walls.every(
      (w) =>
        unique(w) &&
        (w.locked === undefined || typeof w.locked === 'boolean') &&
        point(w.a) &&
        point(w.b) &&
        (w.a.x !== w.b.x || w.a.y !== w.b.y),
    ) ||
    !plan.objects.every(
      (o) =>
        unique(o) &&
        point(o) &&
        coordinate(o.angle) &&
        coordinate(o.w) &&
        coordinate(o.h) &&
        o.w > 0 &&
        o.h > 0 &&
        (o.type === 'rect' || (o.type === 'circle' && o.w === o.h)) &&
        typeof o.name === 'string' &&
        typeof o.color === 'string' &&
        /^#[a-f0-9]{6}$/i.test(o.color),
    )
  )
    throw Error('Invalid plan')
  return plan
}

export function fit(plan, width, height) {
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity
  function include({ x, y }, dx = 0, dy = 0) {
    left = Math.min(left, x - dx)
    right = Math.max(right, x + dx)
    top = Math.min(top, y - dy)
    bottom = Math.max(bottom, y + dy)
  }
  for (const w of plan.walls) {
    include(w.a)
    include(w.b)
  }
  for (const o of plan.objects) {
    const a = (o.angle * Math.PI) / 180,
      c = Math.abs(Math.cos(a)),
      s = Math.abs(Math.sin(a))
    if (o.type === 'circle') include(o, o.w / 2, o.h / 2)
    else include(o, (c * o.w + s * o.h) / 2, (s * o.w + c * o.h) / 2)
  }
  if (left === Infinity) return { x: width / 2, y: height / 2, k: 4 }
  const k = Math.min(
    Math.max(40, width - 160) / (right - left),
    Math.max(40, height - 160) / (bottom - top),
    64,
  )
  return { x: width / 2 - ((left + right) * k) / 2, y: height / 2 - ((top + bottom) * k) / 2, k }
}

export const MIN_ZOOM = 0.04
export const MAX_ZOOM = 200
export const COORD_EPS = 1e-4

export function samePoint(a, b, eps = COORD_EPS) {
  return Math.abs(a.x - b.x) <= eps && Math.abs(a.y - b.y) <= eps
}

export function pinned(walls, p) {
  return walls.some((w) => w && w.locked && (samePoint(w.a, p) || samePoint(w.b, p)))
}

export function editWall(walls, w, length, angle) {
  const reverse = pinned(walls, w.b)
  if (w.locked || (reverse && pinned(walls, w.a))) return
  const r = (angle * Math.PI) / 180
  const anchor = reverse ? w.b : w.a
  const d = reverse ? -length : length
  const next = { x: anchor.x + d * Math.cos(r), y: anchor.y + d * Math.sin(r) }
  const old = reverse ? w.a : w.b
  for (const wall of walls)
    for (const key of ['a', 'b']) {
      if (samePoint(wall[key], old)) wall[key] = { ...next }
    }
}
