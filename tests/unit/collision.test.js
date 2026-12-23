import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { gap, move, constrain, valid } from '../../src/collision.js'
import { example } from '../../src/model.js'

const NEAR = 1e-5
const DEG = Math.PI / 180

const rect = (id, x, y, w, h, angle = 0) => ({ id, type: 'rect', x, y, w, h, angle })
const circle = (id, x, y, d) => ({ id, type: 'circle', x, y, w: d, h: d, angle: 0 })
const wall = (id, x1, y1, x2, y2, locked = true) => ({
  id,
  a: { x: x1, y: y1 },
  b: { x: x2, y: y2 },
  locked,
})
const planOf = (objects = [], walls = []) => ({ name: 'Test', objects, walls })

function assertNear(actual, expected, tol = NEAR, msg) {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg ? msg + ': ' : ''}expected ${actual} to be within ${tol} of ${expected} (diff=${actual - expected})`,
  )
}

function pointOnBoundary(p, target, tol = 1e-4) {
  if (target.a && target.b) {
    const dx = target.b.x - target.a.x
    const dy = target.b.y - target.a.y
    const lenSq = dx * dx + dy * dy
    const u = lenSq > 0 ? Math.max(0, Math.min(1, ((p.x - target.a.x) * dx + (p.y - target.a.y) * dy) / lenSq)) : 0
    const qx = target.a.x + u * dx
    const qy = target.a.y + u * dy
    return Math.hypot(p.x - qx, p.y - qy) <= tol
  }
  if (target.type === 'circle') {
    const r = target.w * 0.5
    return Math.abs(Math.hypot(p.x - target.x, p.y - target.y) - r) <= tol
  }
  const rad = (target.angle || 0) * DEG
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  const rx = p.x - target.x
  const ry = p.y - target.y
  const lx = Math.abs(rx * c + ry * s)
  const ly = Math.abs(-rx * s + ry * c)
  const hw = target.w * 0.5
  const hh = target.h * 0.5
  return (
    lx <= hw + tol &&
    ly <= hh + tol &&
    (Math.abs(lx - hw) <= tol || Math.abs(ly - hh) <= tol)
  )
}

function assertGapInvariants(o, target, g, { checkWitness = true, checkPushIncreases = true } = {}) {
  assert.ok(Number.isFinite(g.distance), 'distance finite')
  assert.ok(Number.isFinite(g.nx) && Number.isFinite(g.ny), 'normal finite')
  assert.ok(Number.isFinite(g.ax) && Number.isFinite(g.ay), 'point a finite')
  assert.ok(Number.isFinite(g.bx) && Number.isFinite(g.by), 'point b finite')
  assertNear(Math.hypot(g.nx, g.ny), 1, 1e-6, 'unit normal length')

  if (checkWitness) {
    assert.ok(pointOnBoundary({ x: g.ax, y: g.ay }, o), `a=(${g.ax},${g.ay}) must lie on o boundary`)
    assert.ok(pointOnBoundary({ x: g.bx, y: g.by }, target), `b=(${g.bx},${g.by}) must lie on target boundary`)
    assertNear(g.ax - g.bx, g.distance * g.nx, 1e-4, 'a.x - b.x = d * nx')
    assertNear(g.ay - g.by, g.distance * g.ny, 1e-4, 'a.y - b.y = d * ny')
  }

  if (checkPushIncreases) {
    const eps = 0.05
    const pushed = { ...o, x: o.x + g.nx * eps, y: o.y + g.ny * eps }
    const g2 = gap(pushed, target)
    assert.ok(
      g2.distance > g.distance + eps * 0.5,
      `moving o by +n must increase gap: before=${g.distance}, after=${g2.distance}`,
    )
  }
}

describe('gap()', () => {
  it('circle vs circle: separated, touching, overlapping, concentric', () => {
    const c1 = circle('c1', 0, 0, 20)
    const c2 = circle('c2', 30, 0, 20)
    const gSep = gap(c1, c2)
    assertNear(gSep.distance, 10)
    assertNear(gSep.nx, -1)
    assertNear(gSep.ny, 0)
    assertNear(gSep.ax, 10)
    assertNear(gSep.ay, 0)
    assertNear(gSep.bx, 20)
    assertNear(gSep.by, 0)
    assertGapInvariants(c1, c2, gSep)

    const cTouch = circle('c2', 20, 0, 20)
    const gTouch = gap(c1, cTouch)
    assertNear(gTouch.distance, 0)
    assertGapInvariants(c1, cTouch, gTouch)

    const cOver = circle('c2', 12, 0, 20)
    const gOver = gap(c1, cOver)
    assertNear(gOver.distance, -8)
    assertNear(gOver.nx, -1)
    assertGapInvariants(c1, cOver, gOver)

    const cSame = circle('c2', 0, 0, 20)
    const gSame = gap(c1, cSame)
    assertNear(gSame.distance, -20)
    assertGapInvariants(c1, cSame, gSame)
  })

  it('circle vs wall: face, endpoint, touching, overlapping, on segment, zero-length', () => {
    const w = wall('w', 0, 0, 100, 0)
    const cAbove = circle('c', 50, 15, 10)
    const g1 = gap(cAbove, w)
    assertNear(g1.distance, 10)
    assertNear(g1.nx, 0)
    assertNear(g1.ny, 1)
    assertNear(g1.bx, 50)
    assertNear(g1.by, 0)
    assertGapInvariants(cAbove, w, g1)

    const cEnd = circle('c', 103, 4, 4) // distance from (100,0) is 5, radius 2 => gap 3
    const gEnd = gap(cEnd, w)
    assertNear(gEnd.distance, 3)
    assertNear(gEnd.nx, 0.6)
    assertNear(gEnd.ny, 0.8)
    assertGapInvariants(cEnd, w, gEnd)

    const cTouch = circle('c', 40, -5, 10)
    const gTouch = gap(cTouch, w)
    assertNear(gTouch.distance, 0)
    assertNear(gTouch.ny, -1)
    assertGapInvariants(cTouch, w, gTouch)

    const cOver = circle('c', 40, 2, 10)
    const gOver = gap(cOver, w)
    assertNear(gOver.distance, -3)
    assertNear(gOver.ny, 1)
    assertGapInvariants(cOver, w, gOver)

    const cOnLine = circle('c', 40, 0, 10)
    const gOnLine = gap(cOnLine, w)
    assertNear(gOnLine.distance, -5)
    assertGapInvariants(cOnLine, w, gOnLine)

    const wZero = wall('wz', 10, 10, 10, 10)
    const cZero = circle('c', 13, 14, 4)
    const gZero = gap(cZero, wZero)
    assertNear(gZero.distance, 3)
    assertGapInvariants(cZero, wZero, gZero)
  })

  it('circle vs rect & rect vs circle: face, corner, overlap, center inside, symmetry', () => {
    const r = rect('r', 50, 50, 40, 20, 0) // x: 30..70, y: 40..60
    const cFace = circle('c', 80, 50, 10)
    const gCR = gap(cFace, r)
    assertNear(gCR.distance, 5)
    assertNear(gCR.nx, 1)
    assertNear(gCR.ny, 0)
    assertGapInvariants(cFace, r, gCR)

    const gRC = gap(r, cFace)
    assertNear(gRC.distance, 5)
    assertNear(gRC.nx, -1)
    assertNear(gRC.ny, 0)
    assertNear(gRC.ax, gCR.bx)
    assertNear(gRC.ay, gCR.by)
    assertNear(gRC.bx, gCR.ax)
    assertNear(gRC.by, gCR.ay)
    assertGapInvariants(r, cFace, gRC)

    // Corner Voronoi: circle at (73, 64), radius 2, corner (70, 60) -> dist 5 - 2 = 3
    const cCorner = circle('c', 73, 64, 4)
    const gCorner = gap(cCorner, r)
    assertNear(gCorner.distance, 3)
    assertNear(gCorner.nx, 0.6)
    assertNear(gCorner.ny, 0.8)
    assertGapInvariants(cCorner, r, gCorner)

    // Circle center strictly inside rect: closest edge is y=60 (dist 2) + radius 5 => -7
    const cInside = circle('c', 50, 58, 10)
    const gIn = gap(cInside, r)
    assertNear(gIn.distance, -7)
    assertNear(gIn.nx, 0)
    assertNear(gIn.ny, 1)
    assertGapInvariants(cInside, r, gIn)

    // Rotated rect 45 deg vs circle
    const rRot = rect('r', 0, 0, 20, 20, 45) // corner at (10*sqrt(2), 0)
    const cRot = circle('c', 10 * Math.SQRT2 + 8, 0, 6)
    const gRot = gap(cRot, rRot)
    assertNear(gRot.distance, 5)
    assertNear(gRot.nx, 1)
    assertNear(gRot.ny, 0)
    assertGapInvariants(cRot, rRot, gRot)
  })

  it('rect vs wall: axis-aligned, rotated, angled wall, endpoint, overlapping, zero-length', () => {
    const w = wall('w', 0, 0, 100, 0)
    const rSep = rect('r', 50, 20, 40, 20, 0)
    const gSep = gap(rSep, w)
    assertNear(gSep.distance, 10)
    assertNear(gSep.nx, 0)
    assertNear(gSep.ny, 1)
    assertGapInvariants(rSep, w, gSep)

    const rTouch = rect('r', 50, 10, 40, 20, 0)
    const gTouch = gap(rTouch, w)
    assertNear(gTouch.distance, 0)
    assertGapInvariants(rTouch, w, gTouch)

    const rOver = rect('r', 50, 6, 40, 20, 0)
    const gOver = gap(rOver, w)
    assertNear(gOver.distance, -4)
    assertNear(gOver.nx, 0)
    assertNear(gOver.ny, 1)
    assertGapInvariants(rOver, w, gOver)

    // Rotated 45° square above horizontal wall
    const rRot = rect('r', 50, 10 * Math.SQRT2 + 3, 20, 20, 45)
    const gRot = gap(rRot, w)
    assertNear(gRot.distance, 3)
    assertNear(gRot.nx, 0)
    assertNear(gRot.ny, 1)
    assertGapInvariants(rRot, w, gRot)

    // Angled 30° wall vs aligned 30° rect at exact offset
    const a = 30 * DEG
    const nx = -Math.sin(a)
    const ny = Math.cos(a)
    const wAng = wall('wa', 0, 0, 200 * Math.cos(a), 200 * Math.sin(a))
    const midX = 100 * Math.cos(a)
    const midY = 100 * Math.sin(a)
    const rAng = rect('ra', midX + 15 * nx, midY + 15 * ny, 40, 20, 30)
    const gAng = gap(rAng, wAng)
    assertNear(gAng.distance, 5)
    assertNear(gAng.nx, nx)
    assertNear(gAng.ny, ny)
    assertGapInvariants(rAng, wAng, gAng)

    // Rect centered directly on wall
    const rMid = rect('rm', 50, 0, 40, 20, 0)
    const gMid = gap(rMid, w)
    assertNear(gMid.distance, -10)
    assertGapInvariants(rMid, w, gMid)

    // Zero-length wall
    const wPt = wall('wp', 50, 0, 50, 0)
    const gPt = gap(rSep, wPt)
    assertNear(gPt.distance, 10)
    assertGapInvariants(rSep, wPt, gPt)

    // Wall completely inside rect
    const wInside = wall('wi', 45, 18, 55, 18)
    const gInside = gap(rSep, wInside)
    assertNear(gInside.distance, -8)
    assertNear(gInside.nx, 0)
    assertNear(gInside.ny, 1)
    assertGapInvariants(rSep, wInside, gInside)

    // Overlapping rotated rect vs angled wall
    const rAngOver = rect('rao', midX + 6 * nx, midY + 6 * ny, 40, 20, 30)
    const gAngOver = gap(rAngOver, wAng)
    assertNear(gAngOver.distance, -4)
    assertNear(gAngOver.nx, nx)
    assertNear(gAngOver.ny, ny)
    assertGapInvariants(rAngOver, wAng, gAngOver)

    // Diagonal wall cutting across top-right corner of rect (center 0,0, 20x20 => corner at 10,10)
    const rBox = rect('rb', 0, 0, 20, 20, 0)
    const wDiag = wall('wd', 7, 11, 11, 7) // closest point on line is (9,9), distance from corner (10,10) is sqrt(2)
    const gDiag = gap(rBox, wDiag)
    assertNear(gDiag.distance, -Math.SQRT2, 1e-4)
    assertGapInvariants(rBox, wDiag, gDiag)
  })

  it('rect vs rect: separated, touching, overlapping, rotated pairs', () => {
    const a = rect('a', 0, 0, 20, 10, 0)
    const bSep = rect('b', 25, 0, 20, 10, 0)
    const gSep = gap(a, bSep)
    assertNear(gSep.distance, 5)
    assertNear(gSep.nx, -1)
    assertNear(gSep.ny, 0)
    assertGapInvariants(a, bSep, gSep)

    const bTouch = rect('b', 20, 0, 20, 10, 0)
    const gTouch = gap(a, bTouch)
    assertNear(gTouch.distance, 0)
    assertNear(gTouch.nx, -1)
    assertGapInvariants(a, bTouch, gTouch)

    const bOver = rect('b', 16, 0, 20, 10, 0)
    const gOver = gap(a, bOver)
    assertNear(gOver.distance, -4)
    assertNear(gOver.nx, -1)
    assertGapInvariants(a, bOver, gOver)

    // Corner-to-corner separated rotated rects
    const r1 = rect('r1', 0, 0, 20, 20, 45)
    const r2 = rect('r2', 20 * Math.SQRT2 + 6, 0, 20, 20, 45)
    const gRot = gap(r1, r2)
    assertNear(gRot.distance, 6)
    assertNear(gRot.nx, -1)
    assertNear(gRot.ny, 0)
    assertGapInvariants(r1, r2, gRot)

    // Rotated overlapping rects with arbitrary angles
    const r3 = rect('r3', 0, 0, 40, 20, 22)
    const r4 = rect('r4', 25, 6, 30, 18, -31)
    const gArbitrary = gap(r3, r4)
    assert.ok(gArbitrary.distance < 0, 'expected penetration')
    assertGapInvariants(r3, r4, gArbitrary)
    // Translating r3 by -distance * n should make them flush (distance ≈ 0).
    const resolved = {
      ...r3,
      x: r3.x - gArbitrary.distance * gArbitrary.nx,
      y: r3.y - gArbitrary.distance * gArbitrary.ny,
    }
    assertNear(gap(resolved, r4).distance, 0, 1e-4)
  })
})

describe('valid()', () => {
  it('checks objects and only locked walls, skips same id, allows flush touch', () => {
    const o = rect('a', 50, 50, 20, 20)
    const wLocked = wall('wl', 60, 0, 60, 100, true)
    const wUnlocked = wall('wu', 50, 0, 50, 100, false)
    const selfCopy = rect('a', 50, 50, 100, 100)
    const otherFar = rect('b', 100, 50, 20, 20)
    const otherTouch = rect('c', 70, 50, 20, 20)
    const otherOver = rect('d', 65, 50, 20, 20)

    assert.equal(valid(o, planOf([selfCopy, otherFar, otherTouch], [wLocked, wUnlocked])), true)
    assert.equal(valid(o, planOf([otherOver], [])), false)
    assert.equal(valid({ ...o, x: 52 }, planOf([], [wLocked])), false)
    assert.equal(valid(o, planOf([], [wUnlocked])), true)
    assert.equal(valid(o, {}), true)
  })
})

describe('move()', () => {
  it('returns new object without mutating inputs, ignores unlocked walls & same id', () => {
    const o = rect('a', 10, 50, 20, 20)
    const desired = { x: 100, y: 50 }
    const plan = planOf([rect('a', 50, 50, 40, 40)], [wall('wu', 50, 0, 50, 100, false)])
    const res = move(o, desired, plan)

    assert.notEqual(res, o)
    assert.equal(o.x, 10)
    assert.equal(res.x, 100)
    assert.equal(res.y, 50)
    assert.equal(res.angle, 0)
  })

  it('prevents high-speed tunneling for circles, rects, and rotated rects', () => {
    const thinWall = wall('w', 100, -1000, 100, 1000, true)
    const plan = planOf([], [thinWall])

    // Circle moving 100,000 inches across zero-thickness wall
    const c = circle('c', 0, 0, 20)
    const cRes = move(c, { x: 100000, y: 0 }, plan, { slide: false })
    assertNear(cRes.x, 90, 1e-4)
    assertNear(gap(cRes, thinWall).distance, 0, 1e-4)

    // Rect moving 100,000 inches across zero-thickness wall
    const r = rect('r', 0, 0, 40, 20, 0)
    const rRes = move(r, { x: 100000, y: 0 }, plan, { slide: false })
    assertNear(rRes.x, 80, 1e-4)
    assertNear(gap(rRes, thinWall).distance, 0, 1e-4)

    // Rotated rect moving 50,000 inches across angled locked wall passing through (500, 120)
    const a = 23 * DEG
    const angWall = wall(
      'wa',
      500 - 1000 * Math.cos(a),
      120 - 1000 * Math.sin(a),
      500 + 1000 * Math.cos(a),
      120 + 1000 * Math.sin(a),
      true,
    )
    const rr = rect('rr', 0, 0, 36, 18, 37)
    const rrRes = move(rr, { x: 50000, y: 12000 }, planOf([], [angWall]), { slide: false })
    assert.ok(rrRes.x < 500, `expected stop before crossing wall, got x=${rrRes.x}`)
    assertNear(gap(rrRes, angWall).distance, 0, 1e-4)
    assert.equal(valid(rrRes, planOf([], [angWall])), true)

    // Circle moving 50,000 inches straight across a tiny circle obstacle
    const tiny = circle('t', 200, 0, 2)
    const cFast = circle('cf', 0, 0, 10)
    const cfRes = move(cFast, { x: 50000, y: 0 }, planOf([tiny], []), { slide: false })
    assertNear(cfRes.x, 194, 1e-4)
    assertNear(gap(cfRes, tiny).distance, 0, 1e-4)

    // Rect moving diagonally at high speed into wall endpoint
    const shortWall = wall('sw', 50, 0, 50, 10, true)
    const rd = rect('rd', 0, 5, 20, 10)
    const rdRes = move(rd, { x: 10000, y: 5 }, planOf([], [shortWall]), { slide: false })
    assertNear(rdRes.x, 40, 1e-4)
  })

  it('handles pure tangency without sticking or snagging', () => {
    const w = wall('w', 0, 0, 200, 0, true)
    // Rect flush against wall sliding right full distance
    const r = rect('r', 20, 10, 20, 20)
    const rRes = move(r, { x: 180, y: 10 }, planOf([], [w]))
    assertNear(rRes.x, 180)
    assertNear(rRes.y, 10)

    // Circle flush against wall sliding past endpoint
    const c = circle('c', 20, 10, 20)
    const cRes = move(c, { x: 250, y: 10 }, planOf([], [w]))
    assertNear(cRes.x, 250)
    assertNear(cRes.y, 10)

    // Circle gliding tangentially past another circle (exact closest distance = 0)
    const obstacle = circle('obs', 50, 20, 20)
    const mover = circle('mv', 0, 0, 20)
    const mRes = move(mover, { x: 100, y: 0 }, planOf([obstacle], []))
    assertNear(mRes.x, 100)
    assertNear(mRes.y, 0)

    // Rect corner grazing another rect corner tangentially
    const rObs = rect('ro', 50, 20, 20, 20)
    const rMov = rect('rm', 0, 0, 20, 20)
    const rmRes = move(rMov, { x: 100, y: 0 }, planOf([rObs], []))
    assertNear(rmRes.x, 100)
    assertNear(rmRes.y, 0)
  })

  it('slides smoothly along straight walls, angled walls, circles, and stops cleanly in corners', () => {
    // Straight wall slide
    const wH = wall('wh', 0, 100, 200, 100, true)
    const r = rect('r', 20, 50, 20, 20)
    const rSlide = move(r, { x: 140, y: 160 }, planOf([], [wH]), { slide: true })
    assertNear(rSlide.x, 140, 1e-4)
    assertNear(rSlide.y, 90, 1e-4)

    // slide: false stops at impact without sliding
    const rNoSlide = move(r, { x: 140, y: 160 }, planOf([], [wH]), { slide: false })
    assert.ok(rNoSlide.x < 140, 'should not slide horizontally when slide:false')
    assertNear(rNoSlide.y, 90, 1e-4)

    // 90° corner: slides along bottom wall until hitting right wall, flush on both!
    const wV = wall('wv', 120, 0, 120, 200, true)
    const cornerRes = move(r, { x: 200, y: 200 }, planOf([], [wH, wV]), { slide: true })
    assertNear(cornerRes.x, 110, 1e-4)
    assertNear(cornerRes.y, 90, 1e-4)
    assertNear(gap(cornerRes, wH).distance, 0, 1e-4)
    assertNear(gap(cornerRes, wV).distance, 0, 1e-4)

    // Angled 45° wall slide
    const wAng = wall('wa', 0, 100, 200, -100, true)
    const c = circle('c', 10, 10, 20)
    const cAng = move(c, { x: 100, y: 100 }, planOf([], [wAng]), { slide: true })
    assertNear(gap(cAng, wAng).distance, 0, 1e-4)
    assert.ok(cAng.x > 40, 'circle should slide along angled wall')
    assert.ok(cAng.y < 50, 'circle should slide up-right along angled wall')

    // Circle sliding around another circle
    const cObs = circle('co', 50, 0, 20)
    const cMov = circle('cm', 0, 4, 20)
    const cSlide = move(cMov, { x: 100, y: 4 }, planOf([cObs], []), { slide: true })
    assert.equal(valid(cSlide, planOf([cObs], [])), true)
    assert.ok(cSlide.y > 4, 'circle should slide around offset obstacle')

    // Acute 60° corner: stops without penetrating either wall
    const wBase = wall('wb', 0, 0, 200, 0, true)
    const wAcute = wall('wac', 100, 0, 50, 50 * Math.sqrt(3), true)
    const cAc = circle('cac', 20, 20, 16)
    const acRes = move(cAc, { x: 200, y: -40 }, planOf([], [wBase, wAcute]), { slide: true })
    assert.equal(valid(acRes, planOf([], [wBase, wAcute])), true)
    assertNear(gap(acRes, wBase).distance, 0, 1e-4)
    assertNear(gap(acRes, wAcute).distance, 0, 1e-4)

    // Rotated rect sliding along another rotated rect (ends flush while projected onto face, clears when past)
    const obsRot = rect('or', 60, 60, 60, 20, 30)
    const movRot = rect('mr', 60, 10, 24, 16, 30)
    const mrFlush = move(movRot, { x: 70, y: 90 }, planOf([obsRot], []), { slide: true })
    assert.equal(valid(mrFlush, planOf([obsRot], [])), true)
    assertNear(gap(mrFlush, obsRot).distance, 0, 1e-4)
    const mrPast = move(movRot, { x: 110, y: 90 }, planOf([obsRot], []), { slide: true })
    assert.equal(valid(mrPast, planOf([obsRot], [])), true)
    assert.ok(mrPast.x > 80 && mrPast.y > 70, 'should slide smoothly past the rotated obstacle')
  })

  it('supports flush snapping including secondary corner snap and respects snap distance', () => {
    const w1 = wall('w1', 0, 100, 200, 100, true)
    const w2 = wall('w2', 120, 0, 120, 200, true)
    const wUnl = wall('wu', 0, 50, 200, 50, false)
    const plan = planOf([], [w1, w2, wUnl])

    // Within snap distance (3" gap, snap=4") => snaps flush to w1
    const r = rect('r', 50, 50, 20, 20)
    const rSnap = move(r, { x: 50, y: 87 }, plan, { snap: 4 })
    assertNear(rSnap.y, 90, 1e-4)
    assertNear(gap(rSnap, w1).distance, 0, 1e-4)

    // Beyond snap distance (5" gap, snap=4") => stays put
    const rNo = move(r, { x: 50, y: 85 }, plan, { snap: 4 })
    assertNear(rNo.y, 85, 1e-4)

    // Corner double snap: 2" from w1 and 3" from w2 with snap=4 => flush on BOTH!
    const rCorner = move(r, { x: 107, y: 88 }, plan, { snap: 4 })
    assertNear(rCorner.x, 110, 1e-4)
    assertNear(rCorner.y, 90, 1e-4)
    assertNear(gap(rCorner, w1).distance, 0, 1e-4)
    assertNear(gap(rCorner, w2).distance, 0, 1e-4)
  })

  it('autoRotate aligns rect flush safely to nearby angled locked wall', () => {
    const angle = 30
    const rad = angle * DEG
    const nx = -Math.sin(rad)
    const ny = Math.cos(rad)
    const wAng = wall('wa', 0, 0, 200 * Math.cos(rad), 200 * Math.sin(rad), true)
    const mx = 100 * Math.cos(rad)
    const my = 100 * Math.sin(rad)
    const plan = planOf([], [wAng])

    // Default autoRotate: false never changes angle
    const r = rect('r', mx + 30 * nx, my + 30 * ny, 40, 20, 0)
    const rNoRot = move(r, { x: mx + 18 * nx, y: my + 18 * ny }, plan)
    assertNear(rNoRot.angle, 0)

    // autoRotate: true aligns rect flush to 30° wall
    const rRot = move(r, { x: mx + 18 * nx, y: my + 18 * ny }, plan, { autoRotate: true, snap: 10 })
    assertNear(rRot.angle, 30, 1e-4)
    assertNear(gap(rRot, wAng).distance, 0, 1e-4)
    assert.equal(valid(rRot, plan), true)

    // Shortest mod-90 delta: rect at 85° near 30° wall aligns to 120° (+35°)
    const r85 = rect('r85', mx + 30 * nx, my + 30 * ny, 20, 40, 85)
    const r85Res = move(r85, { x: mx + 22 * nx, y: my + 22 * ny }, plan, { autoRotate: true, snap: 10 })
    assertNear(r85Res.angle, 120, 1e-4)
    assertNear(gap(r85Res, wAng).distance, 0, 1e-4)

    // Respects snap radius: outside snap=2 does NOT auto-rotate
    const rFar = move(r, { x: mx + 25 * nx, y: my + 25 * ny }, plan, { autoRotate: true, snap: 2 })
    assertNear(rFar.angle, 0)

    // Does NOT auto-rotate to unlocked walls
    const wUnl = wall('wu', 0, 0, 200 * Math.cos(rad), 200 * Math.sin(rad), false)
    const rUnl = move(r, { x: mx + 18 * nx, y: my + 18 * ny }, planOf([], [wUnl]), { autoRotate: true, snap: 10 })
    assertNear(rUnl.angle, 0)

    // Circles never change angle with autoRotate
    const c = circle('c', mx + 30 * nx, my + 30 * ny, 20)
    const cRes = move(c, { x: mx + 12 * nx, y: my + 12 * ny }, plan, { autoRotate: true, snap: 5 })
    assertNear(cRes.angle, 0)
    assertNear(gap(cRes, wAng).distance, 0, 1e-4)

    // Unsafe auto-rotation (blocked by an adjacent object) does NOT introduce overlap
    const blocker = rect('blk', mx + 10 * nx + 18 * Math.cos(rad), my + 10 * ny + 18 * Math.sin(rad), 20, 20, 30)
    const planBlocked = planOf([blocker], [wAng])
    const rStart = rect('rs', mx + 40 * nx, my + 40 * ny, 40, 20, 0)
    const rSafe = move(rStart, { x: mx + 20 * nx, y: my + 20 * ny }, planBlocked, { autoRotate: true, snap: 10 })
    assert.equal(valid(rSafe, planBlocked), true)

    // autoRotate: true with default snap=0 works within default range, ignores far wall
    const rDefault = move(r, { x: mx + 18 * nx, y: my + 18 * ny }, plan, { autoRotate: true })
    assertNear(rDefault.angle, 30, 1e-4)
    assertNear(gap(rDefault, wAng).distance, 0, 1e-4)
    const rTooFar = move(r, { x: mx + 40 * nx, y: my + 40 * ny }, plan, { autoRotate: true })
    assertNear(rTooFar.angle, 0)

    // Dragging a rect into an angled wall (stops at corner) with autoRotate: true aligns it flush
    const rHit = move(r, { x: mx - 50 * nx, y: my - 50 * ny }, plan, { autoRotate: true })
    assertNear(rHit.angle, 30, 1e-4)
    assertNear(gap(rHit, wAng).distance, 0, 1e-4)
    assert.equal(valid(rHit, plan), true)
  })

  it('allows pre-existing overlaps to move out while blocking new overlaps', () => {
    const wA = wall('wa', 50, 0, 50, 100, true)
    const wB = wall('wb', 0, 0, 0, 100, true)
    const plan = planOf([], [wA, wB])

    // Start overlapping wA by -4" (center x=44, hw=10 => right edge 54 crosses x=50)
    const r = rect('r', 44, 50, 20, 20)
    assert.ok(gap(r, wA).distance < 0)

    // Move OUT to the left => succeeds and stops flush at wB (x=10) without creating new overlap!
    const rOut = move(r, { x: -50, y: 50 }, plan)
    assertNear(rOut.x, 10, 1e-4)
    assertNear(gap(rOut, wB).distance, 0, 1e-4)
    assert.ok(gap(rOut, wA).distance > 0)

    // Try moving deeper into wA (+x) => must not deepen overlap
    const rDeeper = move(r, { x: 48, y: 50 }, plan)
    assert.ok(gap(rDeeper, wA).distance >= gap(r, wA).distance - 1e-5)
  })
})

describe('constrain()', () => {
  it('clamps resize with center shift flush against wall and ignores unlocked walls / same id', () => {
    const wLocked = wall('wl', 100, 0, 100, 100, true)
    const wUnlocked = wall('wu', 80, 0, 80, 100, false)
    const plan = planOf([rect('a', 90, 50, 40, 40)], [wLocked, wUnlocked])

    // Anchor left edge at x=20; grow width from 40 (center 40) to 100 (center 70, right edge 120)
    const o = rect('a', 40, 50, 40, 20)
    const desired = rect('a', 70, 50, 100, 20)
    const res = constrain(o, desired, plan)

    assert.notEqual(res, o)
    assertNear(res.x + res.w * 0.5, 100, 1e-3, 'right edge should stop flush at x=100')
    assertNear(res.x - res.w * 0.5, 20, 1e-3, 'left edge should remain anchored at x=20')
    assert.equal(valid(res, plan), true)
  })

  it('clamps circle resize flush against obstacle', () => {
    const w = wall('w', 50, 0, 50, 100, true)
    const c = circle('c', 30, 50, 20)
    const res = constrain(c, circle('c', 30, 50, 80), planOf([], [w]))
    assertNear(res.w, 40, 1e-3)
    assertNear(res.h, 40, 1e-3)
    assertNear(gap(res, w).distance, 0, 1e-3)
  })

  it('prevents rotational tunneling through a thin locked wall when start and end are both clear', () => {
    // Vertical locked wall at x=15, y from -20 to 20.
    // Long thin rect (w=10, h=40) centered at (0,0):
    //   at angle 0°: x in [-5, 5] (CLEAR!)
    //   at angle 90°: x in [-20, 20] (passes across wall, let's make wall at x=12, y=12..40 so 180° sweeps through and clears!)
    const w = wall('w', 12, 12, 30, 12, true)
    const r = rect('r', 0, 0, 60, 8, 0) // at 0°: y in [-4, 4] CLEAR; at 180°: y in [-4, 4] CLEAR; at ~30° sweeps RIGHT THROUGH wall!
    assert.equal(valid(r, planOf([], [w])), true)
    assert.equal(valid({ ...r, angle: 180 }, planOf([], [w])), true)

    const res = constrain(r, { ...r, angle: 180 }, planOf([], [w]))
    assert.ok(res.angle > 0 && res.angle < 45, `should stop before tunneling, got angle=${res.angle}`)
    assertNear(gap(res, w).distance, 0, 1e-3)
    assert.equal(valid(res, planOf([], [w])), true)
  })

  it('prevents tunneling during simultaneous resize + center shift + rotation', () => {
    const w = wall('w', 20, -200, 20, 200, true)
    const o = rect('o', 0, 0, 20, 10, 0)
    // Moves completely across wall while growing and spinning
    const desired = rect('o', 80, 10, 50, 24, 135)
    const res = constrain(o, desired, planOf([], [w]))
    assert.ok(res.x < 20, `should not tunnel across wall, got x=${res.x}`)
    assertNear(gap(res, w).distance, 0, 1e-3)
    assert.equal(valid(res, planOf([], [w])), true)
  })

  it('wraps rotation via shortest arc across 0°/360°', () => {
    const w = wall('w', -100, 50, 100, 50, true)
    const o = rect('o', 0, 0, 20, 10, 359)
    const res = constrain(o, { ...o, angle: 1 }, planOf([], [w]))
    assertNear(res.angle, 1)
  })

  it('allows shrinking out of pre-existing overlap while blocking worsening', () => {
    const w = wall('w', 50, 0, 50, 100, true)
    const o = rect('o', 40, 50, 30, 20) // right edge at 55 => overlaps by -5
    const pre = gap(o, w).distance
    assertNear(pre, -5)

    // Shrinking width to 16 (right edge at 48) moves completely out
    const shrunk = constrain(o, rect('o', 40, 50, 16, 20), planOf([], [w]))
    assertNear(shrunk.w, 16)
    assert.ok(gap(shrunk, w).distance > 0)

    // Growing width to 50 deepens overlap => clamped at start
    const grown = constrain(o, rect('o', 40, 50, 50, 20), planOf([], [w]))
    assertNear(grown.w, 30, 1e-3)
  })

  it('guards invalid desired dimensions safely', () => {
    const o = rect('o', 10, 20, 30, 40, 15)
    const res = constrain(o, { ...o, w: 0, h: -5 }, planOf())
    assert.deepEqual(res, o)
    assert.notEqual(res, o)
  })
})

describe('FloorPlanner example plan & randomized stress test', () => {
  it('works cleanly with example() plan walls locked and stays fast', () => {
    const { plan } = example()
    const lockedPlan = {
      ...plan,
      walls: plan.walls.map((w) => ({ ...w, locked: true })),
    }
    const coffee = lockedPlan.objects.find((o) => o.name === 'Coffee table')
    assert.equal(valid(coffee, lockedPlan), true)

    // Try dragging coffee table way past every wall
    const targets = [
      { x: -500, y: 80 },
      { x: 500, y: 80 },
      { x: 96, y: -500 },
      { x: 96, y: 500 },
    ]
    for (const d of targets) {
      const res = move(coffee, d, lockedPlan, { slide: true, snap: 2 })
      assert.equal(valid(res, lockedPlan), true, `move to (${d.x},${d.y}) must stay valid`)
    }
  })

  it('200 randomized moves and 100 randomized constrains never introduce overlap', () => {
    let seed = 42
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 0x100000000
    }
    const walls = [
      wall('w0', 0, 0, 200, 0, true),
      wall('w1', 200, 0, 200, 150, true),
      wall('w2', 200, 150, 0, 200, true),
      wall('w3', 0, 200, 0, 0, true),
      wall('wu', 80, 0, 80, 200, false),
    ]
    const objects = [
      rect('o1', 50, 50, 30, 18, 25),
      circle('o2', 140, 60, 24),
      rect('o3', 120, 120, 40, 16, -15),
    ]
    const plan = planOf(objects, walls)

    const t0 = performance.now()
    for (let i = 0; i < 200; i++) {
      const o = i % 2 === 0 ? rect('m', 90, 90, 20, 12, (rand() - 0.5) * 360) : circle('m', 90, 90, 14)
      if (!valid(o, plan)) continue
      const desired = { x: (rand() - 0.25) * 300, y: (rand() - 0.25) * 300 }
      const res = move(o, desired, plan, {
        slide: rand() > 0.2,
        snap: rand() > 0.5 ? 3 : 0,
        autoRotate: rand() > 0.5,
      })
      assert.equal(valid(res, plan), true, `random move #${i} introduced overlap`)
    }

    for (let i = 0; i < 100; i++) {
      const o = i % 2 === 0 ? rect('c', 90, 90, 16, 10, (rand() - 0.5) * 360) : circle('c', 90, 90, 12)
      if (!valid(o, plan)) continue
      const d =
        o.type === 'circle'
          ? circle('c', o.x + (rand() - 0.5) * 80, o.y + (rand() - 0.5) * 80, 4 + rand() * 80)
          : rect(
              'c',
              o.x + (rand() - 0.5) * 60,
              o.y + (rand() - 0.5) * 60,
              4 + rand() * 80,
              4 + rand() * 60,
              o.angle + (rand() - 0.5) * 240,
            )
      const res = constrain(o, d, plan)
      assert.equal(valid(res, plan), true, `random constrain #${i} introduced overlap`)
    }
    const elapsed = performance.now() - t0
    assert.ok(elapsed < 2000, `stress test too slow: ${elapsed.toFixed(1)}ms`)
  })
})
it('rejects auto alignment when a corner sweeps a pin between two clear poses', () => {
  const slope = wall('slope',-100,-100/Math.sqrt(3),100,100/Math.sqrt(3))
  const box = rect('desk',0,15,40,6)
  const pin = circle('pin',20*Math.cos(15*DEG),15+20*Math.sin(15*DEG),1)
  const scene = planOf([pin],[slope])
  assert.equal(valid(box,scene),true)
  assert.equal(valid({...box,angle:15},scene),false)
  assert.equal(valid({...box,angle:30},scene),true)
  assertNear(move(box,box,scene,{autoRotate:true}).angle,0)
  assertNear(move(box,box,planOf([],[slope]),{autoRotate:true}).angle,30)
})
