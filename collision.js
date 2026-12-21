// 2D collision, signed gap, continuous swept movement, and constraint math
// for FloorPlanner objects (center-positioned rects/circles, clockwise degrees)
// and finite zero-thickness walls (only `wall.locked` blocks movement/placement).

const EPS = 1e-7
const ZERO_EPS = 1e-12
const TIME_EPS = 1e-9
const MAX_SLIDE_ITERS = 6
const DEFAULT_AUTO_ROTATE_RANGE = 2
const CONSTRAIN_POS_EPS = 1e-6
const CONSTRAIN_MAX_EVALS = 2048

const DEG_TO_RAD = Math.PI / 180
const RAD_TO_DEG = 180 / Math.PI

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)

function isWall(target) {
  return target != null && target.a != null && target.b != null
}

function sameId(a, b) {
  if (a === b) return true
  return a != null && b != null && a.id != null && b.id != null && a.id === b.id
}

function shapeFromObject(o) {
  const angle = o.angle || 0
  if (o.type === 'circle') {
    const r = o.w * 0.5
    return {
      kind: 'circle',
      x: o.x,
      y: o.y,
      r,
      minX: o.x - r,
      maxX: o.x + r,
      minY: o.y - r,
      maxY: o.y + r,
      raw: o,
    }
  }
  const rad = angle * DEG_TO_RAD
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  const hw = o.w * 0.5
  const hh = o.h * 0.5
  const ex = Math.abs(c) * hw + Math.abs(s) * hh
  const ey = Math.abs(s) * hw + Math.abs(c) * hh
  const ux = c
  const uy = s
  const vx = -s
  const vy = c
  return {
    kind: 'rect',
    x: o.x,
    y: o.y,
    w: o.w,
    h: o.h,
    hw,
    hh,
    angle,
    ux,
    uy,
    vx,
    vy,
    minX: o.x - ex,
    maxX: o.x + ex,
    minY: o.y - ey,
    maxY: o.y + ey,
    c0x: o.x - hw * ux - hh * vx,
    c0y: o.y - hw * uy - hh * vy,
    c1x: o.x + hw * ux - hh * vx,
    c1y: o.y + hw * uy - hh * vy,
    c2x: o.x + hw * ux + hh * vx,
    c2y: o.y + hw * uy + hh * vy,
    c3x: o.x - hw * ux + hh * vx,
    c3y: o.y - hw * uy + hh * vy,
    raw: o,
  }
}

function shapeFromWall(w) {
  const ax = w.a.x
  const ay = w.a.y
  const bx = w.b.x
  const by = w.b.y
  const dx = bx - ax
  const dy = by - ay
  const len = Math.hypot(dx, dy)
  let tx = 1
  let ty = 0
  let nx = 0
  let ny = 1
  if (len > ZERO_EPS) {
    tx = dx / len
    ty = dy / len
    nx = -ty
    ny = tx
  }
  return {
    kind: 'wall',
    ax,
    ay,
    bx,
    by,
    mx: (ax + bx) * 0.5,
    my: (ay + by) * 0.5,
    dx,
    dy,
    len,
    hl: len * 0.5,
    tx,
    ty,
    nx,
    ny,
    minX: ax < bx ? ax : bx,
    maxX: ax > bx ? ax : bx,
    minY: ay < by ? ay : by,
    maxY: ay > by ? ay : by,
    raw: w,
  }
}

function toShape(target) {
  return isWall(target) ? shapeFromWall(target) : shapeFromObject(target)
}

function collectTargets(o, plan) {
  const targets = []
  if (!plan) return targets
  const objects = plan.objects
  if (Array.isArray(objects)) {
    for (let i = 0; i < objects.length; i++) {
      const other = objects[i]
      if (!other || sameId(o, other)) continue
      targets.push(shapeFromObject(other))
    }
  }
  const walls = plan.walls
  if (Array.isArray(walls)) {
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i]
      if (!w || !w.locked || sameId(o, w)) continue
      targets.push(shapeFromWall(w))
    }
  }
  return targets
}

function aabbOverlap(a, b, pad = 0) {
  return (
    a.minX <= b.maxX + pad &&
    a.maxX >= b.minX - pad &&
    a.minY <= b.maxY + pad &&
    a.maxY >= b.minY - pad
  )
}

function sweptAabbOverlap(shape, dx, dy, target, pad = 0) {
  const minX = dx < 0 ? shape.minX + dx : shape.minX
  const maxX = dx > 0 ? shape.maxX + dx : shape.maxX
  const minY = dy < 0 ? shape.minY + dy : shape.minY
  const maxY = dy > 0 ? shape.maxY + dy : shape.maxY
  return (
    minX <= target.maxX + pad &&
    maxX >= target.minX - pad &&
    minY <= target.maxY + pad &&
    maxY >= target.minY - pad
  )
}

function makeGap(distance, nx, ny, ax, ay, bx, by) {
  return { distance, nx, ny, ax, ay, bx, by }
}

// Closest point on segment w to point (px, py); normal points from segment toward point.
function pointToWall(px, py, w) {
  let qx = w.ax
  let qy = w.ay
  if (w.len > ZERO_EPS) {
    const u = clamp(((px - w.ax) * w.dx + (py - w.ay) * w.dy) / (w.len * w.len), 0, 1)
    qx = w.ax + u * w.dx
    qy = w.ay + u * w.dy
  }
  const rx = px - qx
  const ry = py - qy
  const d = Math.hypot(rx, ry)
  if (d > ZERO_EPS) {
    return { dist: d, qx, qy, nx: rx / d, ny: ry / d }
  }
  return { dist: 0, qx, qy, nx: w.nx, ny: w.ny }
}

// Signed distance from point (px, py) to OBB r; normal points from OBB toward point.
function pointToRect(px, py, r) {
  const rx = px - r.x
  const ry = py - r.y
  const lx = rx * r.ux + ry * r.uy
  const ly = rx * r.vx + ry * r.vy
  const cx = clamp(lx, -r.hw, r.hw)
  const cy = clamp(ly, -r.hh, r.hh)
  const dlx = lx - cx
  const dly = ly - cy
  if (dlx !== 0 || dly !== 0) {
    const d = Math.hypot(dlx, dly)
    const nlx = dlx / d
    const nly = dly / d
    return {
      dist: d,
      qx: r.x + cx * r.ux + cy * r.vx,
      qy: r.y + cx * r.uy + cy * r.vy,
      nx: nlx * r.ux + nly * r.vx,
      ny: nlx * r.uy + nly * r.vy,
    }
  }
  // Inside (or on boundary of) rect: choose nearest edge.
  const dpX = r.hw - lx
  const dnX = r.hw + lx
  const dpY = r.hh - ly
  const dnY = r.hh + ly
  let minD = dpX
  let nlx = 1
  let nly = 0
  let bx = r.hw
  let by = ly
  if (dnX < minD) {
    minD = dnX
    nlx = -1
    nly = 0
    bx = -r.hw
    by = ly
  }
  if (dpY < minD) {
    minD = dpY
    nlx = 0
    nly = 1
    bx = lx
    by = r.hh
  }
  if (dnY < minD) {
    minD = dnY
    nlx = 0
    nly = -1
    bx = lx
    by = -r.hh
  }
  return {
    dist: -minD,
    qx: r.x + bx * r.ux + by * r.vx,
    qy: r.y + bx * r.uy + by * r.vy,
    nx: nlx * r.ux + nly * r.vx,
    ny: nlx * r.uy + nly * r.vy,
  }
}

function rectSupportRange(r, nx, ny, tx, ty, minimize) {
  const s = minimize ? -1 : 1
  const p0n = r.c0x * nx + r.c0y * ny
  const p1n = r.c1x * nx + r.c1y * ny
  const p2n = r.c2x * nx + r.c2y * ny
  const p3n = r.c3x * nx + r.c3y * ny
  let extN = p0n
  if (s * p1n > s * extN) extN = p1n
  if (s * p2n > s * extN) extN = p2n
  if (s * p3n > s * extN) extN = p3n
  const tol = 1e-9 * (1 + r.w + r.h)
  let minT = Infinity
  let maxT = -Infinity
  const check = (pn, px, py) => {
    if (Math.abs(pn - extN) <= tol) {
      const pt = px * tx + py * ty
      if (pt < minT) minT = pt
      if (pt > maxT) maxT = pt
    }
  }
  check(p0n, r.c0x, r.c0y)
  check(p1n, r.c1x, r.c1y)
  check(p2n, r.c2x, r.c2y)
  check(p3n, r.c3x, r.c3y)
  return { extN, minT, maxT }
}

function wallSupportRange(w, nx, ny, tx, ty) {
  const p0n = w.ax * nx + w.ay * ny
  const p1n = w.bx * nx + w.by * ny
  const extN = p0n > p1n ? p0n : p1n
  const tol = 1e-9 * (1 + w.len)
  let minT = Infinity
  let maxT = -Infinity
  if (Math.abs(p0n - extN) <= tol) {
    const pt = w.ax * tx + w.ay * ty
    if (pt < minT) minT = pt
    if (pt > maxT) maxT = pt
  }
  if (Math.abs(p1n - extN) <= tol) {
    const pt = w.bx * tx + w.by * ty
    if (pt < minT) minT = pt
    if (pt > maxT) maxT = pt
  }
  return { extN, minT, maxT }
}

function witnessFromRanges(oSup, tSup, nx, ny, tx, ty) {
  const lo = Math.max(oSup.minT, tSup.minT)
  const hi = Math.min(oSup.maxT, tSup.maxT)
  const tm = lo <= hi ? (lo + hi) * 0.5 : (oSup.minT + oSup.maxT + tSup.minT + tSup.maxT) * 0.25
  const ax = oSup.extN * nx + tm * tx
  const ay = oSup.extN * ny + tm * ty
  const bx = tSup.extN * nx + tm * tx
  const by = tSup.extN * ny + tm * ty
  return { ax, ay, bx, by }
}

function gapCircleCircle(a, b) {
  const dx = a.x - b.x
  const dy = a.y - b.y
  const d = Math.hypot(dx, dy)
  let nx = 1
  let ny = 0
  if (d > ZERO_EPS) {
    nx = dx / d
    ny = dy / d
  }
  const distance = d - (a.r + b.r)
  return makeGap(
    distance,
    nx,
    ny,
    a.x - a.r * nx,
    a.y - a.r * ny,
    b.x + b.r * nx,
    b.y + b.r * ny,
  )
}

function gapCircleWall(c, w) {
  const res = pointToWall(c.x, c.y, w)
  const distance = res.dist - c.r
  return makeGap(
    distance,
    res.nx,
    res.ny,
    c.x - c.r * res.nx,
    c.y - c.r * res.ny,
    res.qx,
    res.qy,
  )
}

function gapCircleRect(c, r) {
  const res = pointToRect(c.x, c.y, r)
  const distance = res.dist - c.r
  return makeGap(
    distance,
    res.nx,
    res.ny,
    c.x - c.r * res.nx,
    c.y - c.r * res.ny,
    res.qx,
    res.qy,
  )
}

function gapRectRect(a, b) {
  const axesX = [a.ux, a.vx, b.ux, b.vx]
  const axesY = [a.uy, a.vy, b.uy, b.vy]
  const dcx = a.x - b.x
  const dcy = a.y - b.y
  let bestPen = Infinity
  let bestNx = 1
  let bestNy = 0
  let maxGap = -Infinity
  let sepNx = 1
  let sepNy = 0

  for (let i = 0; i < 4; i++) {
    const kx = axesX[i]
    const ky = axesY[i]
    const projA = a.hw * Math.abs(a.ux * kx + a.uy * ky) + a.hh * Math.abs(a.vx * kx + a.vy * ky)
    const projB = b.hw * Math.abs(b.ux * kx + b.uy * ky) + b.hh * Math.abs(b.vx * kx + b.vy * ky)
    const centerDist = dcx * kx + dcy * ky
    // Positive separation moving a along +k or -k
    const sepPos = projA + projB - centerDist // moving a along +k separates
    const sepNeg = projA + projB + centerDist // moving a along -k separates
    const minSep = sepPos <= sepNeg ? sepPos : sepNeg
    const sign = sepPos <= sepNeg ? 1 : -1
    const gapVal = -minSep

    if (gapVal > maxGap) {
      maxGap = gapVal
      sepNx = kx * sign
      sepNy = ky * sign
    }
    if (gapVal > 0) {
      // Strictly separated on this axis; compute exact Euclidean distance below.
      return closestRectRect(a, b, sepNx, sepNy)
    }
    if (minSep < bestPen - 1e-12) {
      bestPen = minSep
      bestNx = kx * sign
      bestNy = ky * sign
    }
  }

  // Overlapping or exactly touching (bestPen >= 0).
  const tx = -bestNy
  const ty = bestNx
  const aSup = rectSupportRange(a, bestNx, bestNy, tx, ty, true)
  const bSup = rectSupportRange(b, bestNx, bestNy, tx, ty, false)
  const w = witnessFromRanges(aSup, bSup, bestNx, bestNy, tx, ty)
  const distance = bestPen === 0 ? 0 : -bestPen
  return makeGap(distance, bestNx, bestNy, w.ax, w.ay, w.bx, w.by)
}

function closestRectRect(a, b, fallbackNx, fallbackNy) {
  let minDist = Infinity
  let ax = a.x
  let ay = a.y
  let bx = b.x
  let by = b.y
  let nx = fallbackNx
  let ny = fallbackNy

  const checkAVert = (px, py) => {
    const res = pointToRect(px, py, b)
    if (res.dist < minDist) {
      minDist = res.dist
      ax = px
      ay = py
      bx = res.qx
      by = res.qy
      nx = res.nx
      ny = res.ny
    }
  }
  const checkBVert = (px, py) => {
    const res = pointToRect(px, py, a)
    if (res.dist < minDist) {
      minDist = res.dist
      ax = res.qx
      ay = res.qy
      bx = px
      by = py
      nx = -res.nx
      ny = -res.ny
    }
  }

  checkAVert(a.c0x, a.c0y)
  checkAVert(a.c1x, a.c1y)
  checkAVert(a.c2x, a.c2y)
  checkAVert(a.c3x, a.c3y)
  checkBVert(b.c0x, b.c0y)
  checkBVert(b.c1x, b.c1y)
  checkBVert(b.c2x, b.c2y)
  checkBVert(b.c3x, b.c3y)

  if (minDist <= ZERO_EPS) {
    return makeGap(0, fallbackNx, fallbackNy, ax, ay, bx, by)
  }
  return makeGap(minDist, nx, ny, ax, ay, bx, by)
}

function gapRectWall(r, w) {
  if (w.len <= ZERO_EPS) {
    const res = pointToRect(w.ax, w.ay, r)
    return makeGap(res.dist, -res.nx, -res.ny, res.qx, res.qy, w.ax, w.ay)
  }
  const axesX = [r.ux, r.vx, w.nx]
  const axesY = [r.uy, r.vy, w.ny]
  let bestPen = Infinity
  let bestNx = 1
  let bestNy = 0
  let maxGap = -Infinity
  let sepNx = 1
  let sepNy = 0

  for (let i = 0; i < 3; i++) {
    const kx = axesX[i]
    const ky = axesY[i]
    const rc = r.x * kx + r.y * ky
    const re = r.hw * Math.abs(r.ux * kx + r.uy * ky) + r.hh * Math.abs(r.vx * kx + r.vy * ky)
    const rMin = rc - re
    const rMax = rc + re
    const p0 = w.ax * kx + w.ay * ky
    const p1 = w.bx * kx + w.by * ky
    const wMin = p0 < p1 ? p0 : p1
    const wMax = p0 > p1 ? p0 : p1

    const sepPos = wMax - rMin // moving r along +k separates
    const sepNeg = rMax - wMin // moving r along -k separates
    const minSep = sepPos <= sepNeg ? sepPos : sepNeg
    const sign = sepPos <= sepNeg ? 1 : -1
    const gapVal = -minSep

    if (gapVal > maxGap) {
      maxGap = gapVal
      sepNx = kx * sign
      sepNy = ky * sign
    }
    if (gapVal > 0) {
      return closestRectWall(r, w, sepNx, sepNy)
    }
    if (minSep < bestPen - 1e-12) {
      bestPen = minSep
      bestNx = kx * sign
      bestNy = ky * sign
    }
  }

  const tx = -bestNy
  const ty = bestNx
  const rSup = rectSupportRange(r, bestNx, bestNy, tx, ty, true)
  const wSup = wallSupportRange(w, bestNx, bestNy, tx, ty)
  const wit = witnessFromRanges(rSup, wSup, bestNx, bestNy, tx, ty)
  const distance = bestPen === 0 ? 0 : -bestPen
  return makeGap(distance, bestNx, bestNy, wit.ax, wit.ay, wit.bx, wit.by)
}

function closestRectWall(r, w, fallbackNx, fallbackNy) {
  let minDist = Infinity
  let ax = r.x
  let ay = r.y
  let bx = w.ax
  let by = w.ay
  let nx = fallbackNx
  let ny = fallbackNy

  const checkEndpoint = (px, py) => {
    const res = pointToRect(px, py, r)
    if (res.dist < minDist) {
      minDist = res.dist
      ax = res.qx
      ay = res.qy
      bx = px
      by = py
      nx = -res.nx
      ny = -res.ny
    }
  }
  const checkCorner = (px, py) => {
    const res = pointToWall(px, py, w)
    if (res.dist < minDist) {
      minDist = res.dist
      ax = px
      ay = py
      bx = res.qx
      by = res.qy
      nx = res.nx
      ny = res.ny
    }
  }

  checkEndpoint(w.ax, w.ay)
  checkEndpoint(w.bx, w.by)
  checkCorner(r.c0x, r.c0y)
  checkCorner(r.c1x, r.c1y)
  checkCorner(r.c2x, r.c2y)
  checkCorner(r.c3x, r.c3y)

  if (minDist <= ZERO_EPS) {
    return makeGap(0, fallbackNx, fallbackNy, ax, ay, bx, by)
  }
  return makeGap(minDist, nx, ny, ax, ay, bx, by)
}

function gapShapes(a, b) {
  if (a.kind === 'circle') {
    if (b.kind === 'circle') return gapCircleCircle(a, b)
    if (b.kind === 'wall') return gapCircleWall(a, b)
    return gapCircleRect(a, b)
  }
  if (b.kind === 'circle') {
    const g = gapCircleRect(b, a)
    return makeGap(g.distance, -g.nx, -g.ny, g.bx, g.by, g.ax, g.ay)
  }
  if (b.kind === 'wall') return gapRectWall(a, b)
  return gapRectRect(a, b)
}

export function gap(o, target) {
  return gapShapes(shapeFromObject(o), toShape(target))
}

export function valid(o, plan) {
  const s = shapeFromObject(o)
  const targets = collectTargets(o, plan)
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i]
    if (!aabbOverlap(s, t, EPS)) continue
    if (gapShapes(s, t).distance < -EPS) return false
  }
  return true
}

// ============================================================================
// Exact analytical swept collision detection (pure translation)
// ============================================================================

// Ray p + t*v (t in [0, 1]) entering open disk centered at (cx, cy) with radius R.
// Returns { t, nx, ny } where n points FROM disk center toward hit point, or null.
function sweepPointCircle(px, py, vx, vy, cx, cy, R) {
  const rx = px - cx
  const ry = py - cy
  const a = vx * vx + vy * vy
  if (a <= 1e-24) return null
  const b = rx * vx + ry * vy
  if (b >= 0) return null // moving away or tangent at t=0
  const cc = rx * rx + ry * ry - R * R
  const d0 = Math.hypot(rx, ry) - R
  if (d0 <= EPS) {
    // Already touching/within tolerance and moving inward (b < 0).
    const speed = Math.sqrt(a)
    if (b < -EPS * speed) {
      const len = Math.hypot(rx, ry)
      if (len > ZERO_EPS) return { t: 0, nx: rx / len, ny: ry / len }
      return { t: 0, nx: -vx / speed, ny: -vy / speed }
    }
    return null
  }
  const disc = b * b - a * cc
  if (disc <= 0) return null
  const sqrtDisc = Math.sqrt(disc)
  // Citardauq form avoids catastrophic cancellation at high speed.
  const t = cc / (-b + sqrtDisc)
  if (t < 0 || t > 1) return null
  // Ignore strictly grazing hits (penetration depth in inches <= EPS).
  const tMid = (t + (-b + sqrtDisc) / a) * 0.5
  const mx = rx + tMid * vx
  const my = ry + tMid * vy
  if (R - Math.hypot(mx, my) <= EPS) return null

  const hx = rx + t * vx
  const hy = ry + t * vy
  const hLen = Math.hypot(hx, hy)
  if (hLen <= ZERO_EPS) return { t, nx: -vx / Math.sqrt(a), ny: -vy / Math.sqrt(a) }
  return { t, nx: hx / hLen, ny: hy / hLen }
}

function earlierHit(best, cand) {
  if (!cand) return best
  if (!best || cand.t < best.t) return cand
  return best
}

// Sweep point (lx, ly) with velocity (vx, vy) against rounded box [-hw, hw] x [-hh, hh] + radius r.
// Returns hit { t, nx, ny } in LOCAL space (normal pointing FROM rounded box toward point), or null.
function sweepPointRoundedBoxLocal(lx, ly, vx, vy, hw, hh, r) {
  let best = null
  const xExt = hw + r
  const yExt = hh + r

  // +X face
  if (vx < 0 && lx >= xExt - EPS) {
    const t = lx <= xExt ? 0 : (xExt - lx) / vx
    if (t >= 0 && t <= 1) {
      const hy = ly + t * vy
      if (hy > -hh && hy < hh) best = earlierHit(best, { t, nx: 1, ny: 0 })
    }
  }
  // -X face
  if (vx > 0 && lx <= -xExt + EPS) {
    const t = lx >= -xExt ? 0 : (-xExt - lx) / vx
    if (t >= 0 && t <= 1) {
      const hy = ly + t * vy
      if (hy > -hh && hy < hh) best = earlierHit(best, { t, nx: -1, ny: 0 })
    }
  }
  // +Y face
  if (vy < 0 && ly >= yExt - EPS) {
    const t = ly <= yExt ? 0 : (yExt - ly) / vy
    if (t >= 0 && t <= 1) {
      const hx = lx + t * vx
      if (hx > -hw && hx < hw) best = earlierHit(best, { t, nx: 0, ny: 1 })
    }
  }
  // -Y face
  if (vy > 0 && ly <= -yExt + EPS) {
    const t = ly >= -yExt ? 0 : (-yExt - ly) / vy
    if (t >= 0 && t <= 1) {
      const hx = lx + t * vx
      if (hx > -hw && hx < hw) best = earlierHit(best, { t, nx: 0, ny: -1 })
    }
  }

  // 4 corner disks
  if (r > 0) {
    best = earlierHit(best, sweepPointCircle(lx, ly, vx, vy, hw, hh, r))
    best = earlierHit(best, sweepPointCircle(lx, ly, vx, vy, -hw, hh, r))
    best = earlierHit(best, sweepPointCircle(lx, ly, vx, vy, hw, -hh, r))
    best = earlierHit(best, sweepPointCircle(lx, ly, vx, vy, -hw, -hh, r))
  }

  return best
}

function sweepCircleWall(c, dx, dy, w) {
  if (w.len <= ZERO_EPS) {
    return sweepPointCircle(c.x, c.y, dx, dy, w.ax, w.ay, c.r)
  }
  // Express circle center and velocity in wall local frame (origin = midpoint, axes = tx/ty, nx/ny).
  const rx = c.x - w.mx
  const ry = c.y - w.my
  const lx = rx * w.tx + ry * w.ty
  const ly = rx * w.nx + ry * w.ny
  const vx = dx * w.tx + dy * w.ty
  const vy = dx * w.nx + dy * w.ny
  const hl = w.hl
  const r = c.r

  let best = null
  // Top face y = +r
  if (vy < 0 && ly >= r - EPS) {
    const t = ly <= r ? 0 : (r - ly) / vy
    if (t >= 0 && t <= 1) {
      const hx = lx + t * vx
      if (hx > -hl && hx < hl) best = earlierHit(best, { t, nx: w.nx, ny: w.ny })
    }
  }
  // Bottom face y = -r
  if (vy > 0 && ly <= -r + EPS) {
    const t = ly >= -r ? 0 : (-r - ly) / vy
    if (t >= 0 && t <= 1) {
      const hx = lx + t * vx
      if (hx > -hl && hx < hl) best = earlierHit(best, { t, nx: -w.nx, ny: -w.ny })
    }
  }
  // Endpoint disks
  best = earlierHit(best, sweepPointCircle(c.x, c.y, dx, dy, w.ax, w.ay, r))
  best = earlierHit(best, sweepPointCircle(c.x, c.y, dx, dy, w.bx, w.by, r))
  return best
}

function sweepCircleRect(c, dx, dy, r) {
  const relX = c.x - r.x
  const relY = c.y - r.y
  const lx = relX * r.ux + relY * r.uy
  const ly = relX * r.vx + relY * r.vy
  const vx = dx * r.ux + dy * r.uy
  const vy = dx * r.vx + dy * r.vy
  const hit = sweepPointRoundedBoxLocal(lx, ly, vx, vy, r.hw, r.hh, c.r)
  if (!hit) return null
  return {
    t: hit.t,
    nx: hit.nx * r.ux + hit.ny * r.vx,
    ny: hit.nx * r.uy + hit.ny * r.vy,
  }
}

function sweepRectCircle(r, dx, dy, c) {
  // Relative motion: circle moves by (-dx, -dy) against stationary rect.
  const hit = sweepCircleRect(c, -dx, -dy, r)
  if (!hit) return null
  return { t: hit.t, nx: -hit.nx, ny: -hit.ny }
}

// Generic swept SAT along provided unit axes.
// targetProj(kx, ky) returns [min, max] interval of stationary target.
// oProj(kx, ky) returns [min, max] interval of moving object o at t=0.
function sweepSatAxes(axesX, axesY, axisCount, dx, dy, oMinArr, oMaxArr, tMinArr, tMaxArr) {
  let tEnter = -Infinity
  let tExit = Infinity
  let hitNx = 0
  let hitNy = 0
  let hasMovingAxis = false

  for (let i = 0; i < axisCount; i++) {
    const kx = axesX[i]
    const ky = axesY[i]
    const oMin = oMinArr[i]
    const oMax = oMaxArr[i]
    const tMin = tMinArr[i]
    const tMax = tMaxArr[i]
    const v = dx * kx + dy * ky

    if (Math.abs(v) <= ZERO_EPS) {
      if (oMax <= tMin + EPS || oMin >= tMax - EPS) return null
      continue
    }

    hasMovingAxis = true
    let t0
    let t1
    let axisNx
    let axisNy
    if (v > 0) {
      t0 = (tMin - oMax) / v
      t1 = (tMax - oMin) / v
      axisNx = -kx
      axisNy = -ky
    } else {
      t0 = (tMax - oMin) / v
      t1 = (tMin - oMax) / v
      axisNx = kx
      axisNy = ky
    }

    if (t0 > tEnter) {
      tEnter = t0
      hitNx = axisNx
      hitNy = axisNy
    }
    if (t1 < tExit) tExit = t1
    if (tEnter >= tExit) return null
  }

  if (!hasMovingAxis) return null
  if (tEnter > 1 || tExit <= 0) return null

  // Scale- and speed-invariant tangency guard: check real penetration depth in inches at midpoint.
  const tMid = (tEnter + tExit) * 0.5
  let minOverlap = Infinity
  for (let i = 0; i < axisCount; i++) {
    const v = dx * axesX[i] + dy * axesY[i]
    const oMinM = oMinArr[i] + tMid * v
    const oMaxM = oMaxArr[i] + tMid * v
    // A wall's projection onto its normal is a point. Measure the translation
    // needed to separate the intervals, not the width of their intersection.
    const ov = Math.min(oMaxM - tMinArr[i], tMaxArr[i] - oMinM)
    if (ov < minOverlap) minOverlap = ov
  }
  if (minOverlap <= EPS) return null

  const t = tEnter < 0 ? 0 : tEnter
  if (t > 1) return null
  return { t, nx: hitNx, ny: hitNy }
}

function sweepRectRect(a, dx, dy, b) {
  const axesX = [a.ux, a.vx, b.ux, b.vx]
  const axesY = [a.uy, a.vy, b.uy, b.vy]
  const oMin = new Array(4)
  const oMax = new Array(4)
  const tMin = new Array(4)
  const tMax = new Array(4)
  for (let i = 0; i < 4; i++) {
    const kx = axesX[i]
    const ky = axesY[i]
    const ac = a.x * kx + a.y * ky
    const ae = a.hw * Math.abs(a.ux * kx + a.uy * ky) + a.hh * Math.abs(a.vx * kx + a.vy * ky)
    const bc = b.x * kx + b.y * ky
    const be = b.hw * Math.abs(b.ux * kx + b.uy * ky) + b.hh * Math.abs(b.vx * kx + b.vy * ky)
    oMin[i] = ac - ae
    oMax[i] = ac + ae
    tMin[i] = bc - be
    tMax[i] = bc + be
  }
  return sweepSatAxes(axesX, axesY, 4, dx, dy, oMin, oMax, tMin, tMax)
}

function sweepRectWall(r, dx, dy, w) {
  if (w.len <= ZERO_EPS) {
    // Treat zero-length wall as a point circle with radius 0.
    const relX = w.ax - r.x
    const relY = w.ay - r.y
    const lx = relX * r.ux + relY * r.uy
    const ly = relX * r.vx + relY * r.vy
    const vx = -(dx * r.ux + dy * r.uy)
    const vy = -(dx * r.vx + dy * r.vy)
    const hit = sweepPointRoundedBoxLocal(lx, ly, vx, vy, r.hw, r.hh, 0)
    if (!hit) return null
    return {
      t: hit.t,
      nx: -(hit.nx * r.ux + hit.ny * r.vx),
      ny: -(hit.nx * r.uy + hit.ny * r.vy),
    }
  }
  const axesX = [r.ux, r.vx, w.nx]
  const axesY = [r.uy, r.vy, w.ny]
  const oMin = new Array(3)
  const oMax = new Array(3)
  const tMin = new Array(3)
  const tMax = new Array(3)
  for (let i = 0; i < 3; i++) {
    const kx = axesX[i]
    const ky = axesY[i]
    const rc = r.x * kx + r.y * ky
    const re = r.hw * Math.abs(r.ux * kx + r.uy * ky) + r.hh * Math.abs(r.vx * kx + r.vy * ky)
    const p0 = w.ax * kx + w.ay * ky
    const p1 = w.bx * kx + w.by * ky
    oMin[i] = rc - re
    oMax[i] = rc + re
    tMin[i] = p0 < p1 ? p0 : p1
    tMax[i] = p0 > p1 ? p0 : p1
  }
  return sweepSatAxes(axesX, axesY, 3, dx, dy, oMin, oMax, tMin, tMax)
}

function sweepPairRaw(o, dx, dy, target) {
  if (o.kind === 'circle') {
    if (target.kind === 'circle') return sweepPointCircle(o.x, o.y, dx, dy, target.x, target.y, o.r + target.r)
    if (target.kind === 'wall') return sweepCircleWall(o, dx, dy, target)
    return sweepCircleRect(o, dx, dy, target)
  }
  if (target.kind === 'circle') return sweepRectCircle(o, dx, dy, target)
  if (target.kind === 'wall') return sweepRectWall(o, dx, dy, target)
  return sweepRectRect(o, dx, dy, target)
}

// Handles pre-existing overlap rules + strict swept TOI for a single pair.
function sweepPair(o, dx, dy, target) {
  if (!sweptAabbOverlap(o, dx, dy, target, EPS)) return null
  const g0 = gapShapes(o, target)
  if (g0.distance < -EPS) {
    // Pre-existing overlap: allow moving out or tangentially; block deepening.
    const vn = dx * g0.nx + dy * g0.ny
    const moveLen = Math.hypot(dx, dy)
    if (vn < -EPS * moveLen) {
      return { t: 0, nx: g0.nx, ny: g0.ny, target }
    }
    return null
  }
  const hit = sweepPairRaw(o, dx, dy, target)
  if (!hit) return null
  return { t: hit.t, nx: hit.nx, ny: hit.ny, target }
}

function translateShape(s, dx, dy) {
  if (dx === 0 && dy === 0) return s
  if (s.kind === 'circle') {
    return {
      ...s,
      x: s.x + dx,
      y: s.y + dy,
      minX: s.minX + dx,
      maxX: s.maxX + dx,
      minY: s.minY + dy,
      maxY: s.maxY + dy,
    }
  }
  return {
    ...s,
    x: s.x + dx,
    y: s.y + dy,
    minX: s.minX + dx,
    maxX: s.maxX + dx,
    minY: s.minY + dy,
    maxY: s.maxY + dy,
    c0x: s.c0x + dx,
    c0y: s.c0y + dy,
    c1x: s.c1x + dx,
    c1y: s.c1y + dy,
    c2x: s.c2x + dx,
    c2y: s.c2y + dy,
    c3x: s.c3x + dx,
    c3y: s.c3y + dy,
  }
}

function findEarliestHits(shape, dx, dy, targets) {
  let bestT = Infinity
  const hits = []
  for (let i = 0; i < targets.length; i++) {
    const h = sweepPair(shape, dx, dy, targets[i])
    if (!h) continue
    if (h.t < bestT - TIME_EPS) {
      bestT = h.t
      hits.length = 0
      hits.push(h)
    } else if (Math.abs(h.t - bestT) <= TIME_EPS) {
      hits.push(h)
    }
  }
  if (hits.length === 0) return null
  return { t: bestT, hits }
}

function addUniqueNormal(normals, nx, ny) {
  for (let i = 0; i < normals.length; i++) {
    if (normals[i].nx * nx + normals[i].ny * ny > 1 - 1e-6) return
  }
  normals.push({ nx, ny })
}

// Project remaining displacement vector onto feasible half-spaces defined by active contact normals.
function slideVector(remX, remY, normals, origDirX, origDirY) {
  let vx = remX
  let vy = remY

  if (normals.length === 1) {
    const n = normals[0]
    const vn = vx * n.nx + vy * n.ny
    if (vn < 0) {
      vx -= vn * n.nx
      vy -= vn * n.ny
    }
  } else {
    // Check projections onto each active plane; accept only if feasible for all active planes.
    let bestX = 0
    let bestY = 0
    let bestDot = 0
    const allOk = (px, py) => {
      for (let j = 0; j < normals.length; j++) {
        if (px * normals[j].nx + py * normals[j].ny < -1e-7) return false
      }
      return true
    }
    if (!allOk(vx, vy)) {
      for (let i = 0; i < normals.length; i++) {
        const n = normals[i]
        const vn = remX * n.nx + remY * n.ny
        if (vn >= 0) continue
        const px = remX - vn * n.nx
        const py = remY - vn * n.ny
        if (allOk(px, py)) {
          const d = px * remX + py * remY
          if (d > bestDot) {
            bestDot = d
            bestX = px
            bestY = py
          }
        }
      }
      vx = bestX
      vy = bestY
    }
  }

  // Never reverse against original drag intent.
  if (vx * origDirX + vy * origDirY <= 1e-12) return { x: 0, y: 0 }
  return { x: vx, y: vy }
}

function sweepAndSlide(startShape, desiredX, desiredY, targets, slide) {
  let shape = startShape
  let remX = desiredX - shape.x
  let remY = desiredY - shape.y
  const totalLen = Math.hypot(remX, remY)
  if (totalLen <= 1e-12) return shape

  const origDirX = remX / totalLen
  const origDirY = remY / totalLen
  const activeNormals = []

  const iters = slide ? MAX_SLIDE_ITERS : 1
  for (let iter = 0; iter < iters; iter++) {
    const remLen = Math.hypot(remX, remY)
    if (remLen <= 1e-10) break

    const res = findEarliestHits(shape, remX, remY, targets)
    if (!res) {
      shape = translateShape(shape, remX, remY)
      break
    }

    const stepX = remX * res.t
    const stepY = remY * res.t
    shape = translateShape(shape, stepX, stepY)
    if (!slide) break

    // Clear normals only if we made meaningful progress away from prior contact corner.
    if (res.t > 1e-6) activeNormals.length = 0
    for (let i = 0; i < res.hits.length; i++) {
      addUniqueNormal(activeNormals, res.hits[i].nx, res.hits[i].ny)
    }

    const left = 1 - res.t
    const next = slideVector(remX * left, remY * left, activeNormals, origDirX, origDirY)
    remX = next.x
    remY = next.y
  }

  return shape
}

function recordPreOverlaps(shape, targets) {
  const pre = new Map()
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i]
    if (!aabbOverlap(shape, t, EPS)) continue
    const g = gapShapes(shape, t)
    if (g.distance < -EPS) pre.set(t, g.distance)
  }
  return pre
}

function isPlacementSafe(shape, targets, preOverlaps) {
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i]
    if (!aabbOverlap(shape, t, EPS)) continue
    const g = gapShapes(shape, t)
    const pre = preOverlaps.get(t)
    if (pre !== undefined) {
      if (g.distance < pre - EPS) return false
    } else if (g.distance < -EPS) {
      return false
    }
  }
  return true
}

function depenetratePolish(shape, targets, preOverlaps) {
  let cur = shape
  for (let pass = 0; pass < 2; pass++) {
    let moved = false
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i]
      if (preOverlaps.has(t)) continue
      if (!aabbOverlap(cur, t, EPS)) continue
      const g = gapShapes(cur, t)
      if (g.distance < -1e-10 && g.distance > -1e-4) {
        cur = translateShape(cur, -g.distance * g.nx, -g.distance * g.ny)
        moved = true
      }
    }
    if (!moved) break
  }
  return cur
}

function normalizeDelta90(wallAngleDeg, objAngleDeg) {
  // Smallest rotation in (-45, 45] that makes a rect edge parallel to the wall.
  let d = (((wallAngleDeg - objAngleDeg) % 90) + 90) % 90
  if (d > 45) d -= 90
  return d
}

function tryAutoRotate(o, curShape, targets, preOverlaps, range) {
  if (curShape.kind !== 'rect') return null
  const candidates = []
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i]
    if (t.kind !== 'wall' || t.len <= ZERO_EPS || preOverlaps.has(t)) continue
    if (!aabbOverlap(curShape, t, range + EPS)) continue
    const g = gapShapes(curShape, t)
    if (g.distance < -EPS || g.distance > range) continue
    candidates.push({ wall: t, g })
  }
  if (candidates.length === 0) return null
  candidates.sort((a, b) => a.g.distance - b.g.distance)

  const maxShift = Math.hypot(o.w, o.h) * 0.5 + range + 1
  for (let i = 0; i < candidates.length; i++) {
    const { wall } = candidates[i]
    const wallAngle = Math.atan2(wall.dy, wall.dx) * RAD_TO_DEG
    const delta = normalizeDelta90(wallAngle, curShape.angle)
    if (Math.abs(delta) < 1e-4) continue

    const targetAngle = curShape.angle + delta
    const rotObj = { ...o, x: curShape.x, y: curShape.y, angle: targetAngle }
    const rotShape = shapeFromObject(rotObj)

    // Wall normal pointing toward object center.
    let wnX = wall.nx
    let wnY = wall.ny
    const centerSide = (curShape.x - wall.ax) * wnX + (curShape.y - wall.ay) * wnY
    if (centerSide < 0) {
      wnX = -wnX
      wnY = -wnY
    }
    const halfExt =
      rotShape.hw * Math.abs(rotShape.ux * wnX + rotShape.uy * wnY) +
      rotShape.hh * Math.abs(rotShape.vx * wnX + rotShape.vy * wnY)
    const dCenter = (curShape.x - wall.ax) * wnX + (curShape.y - wall.ay) * wnY
    const shiftLine = halfExt - dCenter

    let aligned = translateShape(rotShape, shiftLine * wnX, shiftLine * wnY)
    let gAligned = gapShapes(aligned, wall)

    // If near an endpoint, fall back to direct gap-based flush shift.
    if (Math.abs(gAligned.distance) > 1e-4) {
      const gRot = gapShapes(rotShape, wall)
      aligned = translateShape(rotShape, -gRot.distance * gRot.nx, -gRot.distance * gRot.ny)
      gAligned = gapShapes(aligned, wall)
    }

    if (Math.abs(gAligned.distance) > 1e-4) continue
    if (Math.hypot(aligned.x - curShape.x, aligned.y - curShape.y) > maxShift) continue
    if (!isPlacementSafe(aligned, targets, preOverlaps)) continue

    // A clear destination alone doesn't guarantee a clear corner sweep.
    // Leave just enough room to turn, then approach the wall face-on.
    // At alignment the projected half-size is halfExt. At an offset t
    // it is halfExt*cos(t) + tangentExtent*sin(t).
    const tangentExtent = Math.abs(rotShape.ux * wnX + rotShape.uy * wnY) > .5
      ? rotShape.hh : rotShape.hw
    const peak = Math.min(Math.abs(delta)*DEG_TO_RAD,Math.atan2(tangentExtent,halfExt))
    const room = Math.max(0,halfExt*Math.cos(peak)+tangentExtent*Math.sin(peak)-dCenter)
    const pivot = sweepAndSlide(curShape,curShape.x+room*wnX,curShape.y+room*wnY,targets,false)
    if (Math.hypot(pivot.x-curShape.x,pivot.y-curShape.y) < room-EPS) continue
    const start = {...o,x:pivot.x,y:pivot.y,angle:curShape.angle}
    const swept = buildMotionAabb(start,start,delta)
    if (targets.some(t => t!==wall && aabbOverlap(swept,t,EPS) &&
      earliestUnsafeTime(start,0,0,0,0,start.angle,delta,delta*DEG_TO_RAD,t,1)<1)) continue
    const turned = shapeFromObject({...start,angle:targetAngle})
    const reached = sweepAndSlide(turned,aligned.x,aligned.y,targets,false)
    if (Math.hypot(reached.x-aligned.x,reached.y-aligned.y)>EPS) continue

    return { shape: aligned, wall, angle: targetAngle }
  }
  return null
}

function applyFlushSnap(shape, targets, preOverlaps, snapDist) {
  if (snapDist <= 0) return shape
  let cur = shape

  // Collect already-flush normals so a secondary snap preserves existing contact.
  const flushNormals = []
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i]
    if (preOverlaps.has(t)) continue
    if (!aabbOverlap(cur, t, EPS * 4)) continue
    const g = gapShapes(cur, t)
    if (Math.abs(g.distance) <= EPS * 4) addUniqueNormal(flushNormals, g.nx, g.ny)
  }

  for (let pass = 0; pass < 2; pass++) {
    let best = null
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i]
      if (preOverlaps.has(t)) continue
      if (!aabbOverlap(cur, t, snapDist + EPS)) continue
      const g = gapShapes(cur, t)
      if (g.distance <= EPS * 4 || g.distance > snapDist) continue
      if (!best || g.distance < best.g.distance) {
        best = { t, g }
      }
    }
    if (!best) break

    let sx = -best.g.distance * best.g.nx
    let sy = -best.g.distance * best.g.ny

    if (flushNormals.length === 1) {
      const fn = flushNormals[0]
      const align = best.g.nx * fn.nx + best.g.ny * fn.ny
      if (Math.abs(align) > 0.99) break
      // Project shift along tangent of already-flush surface so both end up flush.
      const tx = -fn.ny
      const ty = fn.nx
      const denom = best.g.nx * tx + best.g.ny * ty
      if (Math.abs(denom) < 0.1) break
      const s = -best.g.distance / denom
      if (Math.abs(s) > snapDist) break
      sx = s * tx
      sy = s * ty
    } else if (flushNormals.length >= 2) {
      break
    }

    const candidate = sweepAndSlide(cur, cur.x + sx, cur.y + sy, targets, false)
    const moved = Math.hypot(candidate.x - cur.x, candidate.y - cur.y)
    if (moved <= 1e-8) break
    if (!isPlacementSafe(candidate, targets, preOverlaps)) break
    cur = candidate
    addUniqueNormal(flushNormals, best.g.nx, best.g.ny)
  }

  return cur
}

export function move(o, desired, plan, options = {}) {
  const { snap = 0, autoRotate = false, slide = true } = options
  const startShape = shapeFromObject(o)
  const targets = collectTargets(o, plan)
  const preOverlaps = recordPreOverlaps(startShape, targets)

  let cur = sweepAndSlide(startShape, desired.x, desired.y, targets, slide)
  cur = depenetratePolish(cur, targets, preOverlaps)

  let finalAngle = o.angle || 0
  let didAutoRotate = false
  if (autoRotate && cur.kind === 'rect') {
    const range = snap > 0 ? snap : DEFAULT_AUTO_ROTATE_RANGE
    const rotated = tryAutoRotate(o, cur, targets, preOverlaps, range)
    if (rotated) {
      cur = depenetratePolish(rotated.shape, targets, preOverlaps)
      finalAngle = rotated.angle
      didAutoRotate = true
    }
  }

  if (snap > 0) {
    // Allow secondary corner snap even after auto-rotate aligned to one wall.
    const snapped = applyFlushSnap(cur, targets, preOverlaps, snap)
    cur = depenetratePolish(snapped, targets, preOverlaps)
  } else if (didAutoRotate) {
    cur = depenetratePolish(cur, targets, preOverlaps)
  }

  return {
    ...o,
    x: cur.x,
    y: cur.y,
    angle: finalAngle,
  }
}

// ============================================================================
// Continuous constrained resize / rotation (conservative advancement B&B)
// ============================================================================

function computeAngleDelta(startAngle, targetAngle) {
  let d = targetAngle - startAngle
  if (Math.abs(d) > 180) {
    d = (((d % 360) + 540) % 360) - 180
  }
  return d
}

function interpolateShape(o, dx, dy, dw, dh, startAngle, dAngle, t) {
  const w = o.w + dw * t
  const h = o.h + dh * t
  const x = o.x + dx * t
  const y = o.y + dy * t
  if (o.type === 'circle') {
    const r = w * 0.5
    return {
      kind: 'circle',
      x,
      y,
      r,
      minX: x - r,
      maxX: x + r,
      minY: y - r,
      maxY: y + r,
      raw: o,
    }
  }
  const angle = startAngle + dAngle * t
  const rad = angle * DEG_TO_RAD
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  const hw = w * 0.5
  const hh = h * 0.5
  const ex = Math.abs(c) * hw + Math.abs(s) * hh
  const ey = Math.abs(s) * hw + Math.abs(c) * hh
  const ux = c
  const uy = s
  const vx = -s
  const vy = c
  return {
    kind: 'rect',
    x,
    y,
    w,
    h,
    hw,
    hh,
    angle,
    ux,
    uy,
    vx,
    vy,
    minX: x - ex,
    maxX: x + ex,
    minY: y - ey,
    maxY: y + ey,
    c0x: x - hw * ux - hh * vx,
    c0y: y - hw * uy - hh * vy,
    c1x: x + hw * ux - hh * vx,
    c1y: y + hw * uy - hh * vy,
    c2x: x + hw * ux + hh * vx,
    c2y: y + hw * uy + hh * vy,
    c3x: x - hw * ux + hh * vx,
    c3y: y - hw * uy + hh * vy,
    raw: o,
  }
}

function buildMotionAabb(o, desired, dAngle) {
  const minCX = o.x < desired.x ? o.x : desired.x
  const maxCX = o.x > desired.x ? o.x : desired.x
  const minCY = o.y < desired.y ? o.y : desired.y
  const maxCY = o.y > desired.y ? o.y : desired.y
  if (dAngle === 0) {
    const s0 = shapeFromObject(o)
    const s1 = shapeFromObject(desired)
    return {
      minX: Math.min(s0.minX, s1.minX),
      maxX: Math.max(s0.maxX, s1.maxX),
      minY: Math.min(s0.minY, s1.minY),
      maxY: Math.max(s0.maxY, s1.maxY),
    }
  }
  const maxW = o.w > desired.w ? o.w : desired.w
  const maxH = o.h > desired.h ? o.h : desired.h
  const rad = o.type === 'circle' ? maxW * 0.5 : Math.hypot(maxW, maxH) * 0.5
  return {
    minX: minCX - rad,
    maxX: maxCX + rad,
    minY: minCY - rad,
    maxY: maxCY + rad,
  }
}

function earliestUnsafeTime(o, dx, dy, dw, dh, startAngle, dAngle, dAngleRad, target, bestT) {
  const g0 = gapShapes(interpolateShape(o, dx, dy, dw, dh, startAngle, dAngle, 0), target)
  const threshold = g0.distance < -EPS ? g0.distance : 0
  const isUnsafe = (d) => d < threshold - EPS

  // Lipschitz constant of shape vertex displacement w.r.t. parameter t on [a, b].
  const transSpeed = Math.hypot(dx, dy)
  // When orientation stays fixed, the closest supporting plane moves
  // linearly during resizing. A plane that stays clear proves the whole
  // sweep safe, including resizing parallel to a flush edge.
  if (!dAngle || o.type==='circle') {
    const rad = startAngle*DEG_TO_RAD
    const c = Math.cos(rad), s = Math.sin(rad)
    const {nx,ny} = g0
    const growth = o.type==='circle' ? dw/2 :
      (dw*Math.abs(c*nx+s*ny)+dh*Math.abs(c*ny-s*nx))/2
    if (g0.distance+(dx*nx+dy*ny-growth)*bestT>=threshold-EPS) return bestT
  }
  const growSpeed =
    o.type === 'circle' ? Math.abs(dw) * 0.5 : Math.hypot(dw, dh) * 0.5
  const rotSpeed = (a, b) => {
    if (o.type === 'circle' || dAngleRad === 0) return 0
    const wa = o.w + dw * a
    const wb = o.w + dw * b
    const ha = o.h + dh * a
    const hb = o.h + dh * b
    const maxW = wa > wb ? wa : wb
    const maxH = ha > hb ? ha : hb
    return Math.hypot(maxW, maxH) * 0.5 * Math.abs(dAngleRad)
  }

  const evalGap = (t) =>
    gapShapes(interpolateShape(o, dx, dy, dw, dh, startAngle, dAngle, t), target).distance

  const dEnd = evalGap(bestT)
  const stack = [{ a: 0, b: bestT, da: g0.distance, db: dEnd }]
  let hitT = bestT
  let evals = 0

  while (stack.length > 0 && evals < CONSTRAIN_MAX_EVALS) {
    const seg = stack.pop()
    if (seg.a >= hitT) continue
    const b = seg.b <= hitT ? seg.b : hitT
    const db = b === seg.b ? seg.db : evalGap(b)
    const span = b - seg.a
    const L = transSpeed + growSpeed + rotSpeed(seg.a, b)

    if (span <= 0 || L * span <= CONSTRAIN_POS_EPS) {
      if (isUnsafe(db) && seg.a < hitT) {
        hitT = seg.a
      }
      continue
    }

    // Rigorous symmetric lower bound on gap(t) across [a, b].
    const lowerBound = (seg.da + db - L * span) * 0.5
    if (lowerBound >= threshold - EPS) continue

    const m = (seg.a + b) * 0.5
    const dm = evalGap(m)
    evals++

    // Push right half first so left half (earliest time) is explored first!
    stack.push({ a: m, b, da: dm, db })
    stack.push({ a: seg.a, b: m, da: seg.da, db: dm })
  }

  // Budget exhausted near tangency: stop at the earliest unverified interval.
  return stack.length ? Math.min(hitT,stack.at(-1).a) : hitT
}

export function constrain(o, desired, plan) {
  const startAngle = o.angle || 0
  const targetAngle = desired.angle != null ? desired.angle : startAngle
  const wTarget = desired.w != null ? desired.w : o.w
  const hTarget = desired.h != null ? desired.h : o.h
  const xTarget = desired.x != null ? desired.x : o.x
  const yTarget = desired.y != null ? desired.y : o.y

  if (
    !Number.isFinite(xTarget) ||
    !Number.isFinite(yTarget) ||
    !Number.isFinite(wTarget) ||
    !Number.isFinite(hTarget) ||
    !Number.isFinite(targetAngle) ||
    wTarget <= 0 ||
    hTarget <= 0
  ) {
    return { ...o }
  }

  const dx = xTarget - o.x
  const dy = yTarget - o.y
  const dw = wTarget - o.w
  const dh = hTarget - o.h
  const dAngle = computeAngleDelta(startAngle, targetAngle)

  if (dx === 0 && dy === 0 && dw === 0 && dh === 0 && dAngle === 0) {
    return { ...o, x: xTarget, y: yTarget, w: wTarget, h: hTarget, angle: targetAngle }
  }

  const targets = collectTargets(o, plan)
  const motionBox = buildMotionAabb(o, { x: xTarget, y: yTarget, w: wTarget, h: hTarget }, dAngle)
  const nearby = []
  for (let i = 0; i < targets.length; i++) {
    if (aabbOverlap(motionBox, targets[i], EPS)) nearby.push(targets[i])
  }

  if (nearby.length === 0) {
    return { ...o, x: xTarget, y: yTarget, w: wTarget, h: hTarget, angle: targetAngle }
  }

  // Pure translation fast path: exact analytical swept TOI.
  if (dw === 0 && dh === 0 && dAngle === 0) {
    const startShape = shapeFromObject(o)
    let bestT = 1
    for (let i = 0; i < nearby.length; i++) {
      const h = sweepPair(startShape, dx, dy, nearby[i])
      if (h && h.t < bestT) bestT = h.t
    }
    return {
      ...o,
      x: bestT === 1 ? xTarget : o.x + dx * bestT,
      y: bestT === 1 ? yTarget : o.y + dy * bestT,
      w: o.w,
      h: o.h,
      angle: bestT === 1 ? targetAngle : startAngle,
    }
  }

  const dAngleRad = dAngle * DEG_TO_RAD
  let bestT = 1
  for (let i = 0; i < nearby.length; i++) {
    bestT = earliestUnsafeTime(o, dx, dy, dw, dh, startAngle, dAngle, dAngleRad, nearby[i], bestT)
    if (bestT <= 0) {
      bestT = 0
      break
    }
  }

  if (bestT >= 1) {
    return {
      ...o,
      x: xTarget,
      y: yTarget,
      w: wTarget,
      h: hTarget,
      angle: targetAngle,
    }
  }

  return {
    ...o,
    x: o.x + dx * bestT,
    y: o.y + dy * bestT,
    w: o.w + dw * bestT,
    h: o.h + dh * bestT,
    angle: startAngle + dAngle * bestT,
  }
}
