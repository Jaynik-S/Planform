import './styles/clearance.css'
import { gap, move } from './collision.js'
import { fmt, factor } from './units.js'

const SVG_NS = 'http://www.w3.org/2000/svg'
const MAX_GAP_IN = 5
const GAP_EPS = 1e-6
const CHANGE_EPS = 1e-5
const NORMAL_EPS = 1e-6
const LABEL_H = 20
const LABEL_MARGIN = 4
const EDGE_PAD = 6
const TICK_HALF = 4
const LEADER_MIN_PX = 10
const VIEW_PAD_PX = 72
const WALL_CULL_PAD = 0.01

function activeUnit(s) {
  return s?.unit === 'm' ? 'm' : 'in'
}

function getActiveIds(s) {
  if (s?.alwaysGuides === true) return null
  const ids = new Set()
  if (Array.isArray(s?.selection)) {
    for (const id of s.selection) {
      if (typeof id === 'string' && id) ids.add(id)
    }
  }
  if (typeof s?.selected === 'string' && s.selected) {
    ids.add(s.selected)
  }
  return ids
}

function objectBounds(o) {
  if (o.type === 'circle') {
    const r = o.w * 0.5
    return { minX: o.x - r, maxX: o.x + r, minY: o.y - r, maxY: o.y + r }
  }
  const rad = ((o.angle || 0) * Math.PI) / 180
  const c = Math.abs(Math.cos(rad))
  const sn = Math.abs(Math.sin(rad))
  const hx = (c * o.w + sn * o.h) * 0.5
  const hy = (sn * o.w + c * o.h) * 0.5
  return { minX: o.x - hx, maxX: o.x + hx, minY: o.y - hy, maxY: o.y + hy }
}

function wallBounds(w) {
  return {
    minX: Math.min(w.a.x, w.b.x) - WALL_CULL_PAD,
    maxX: Math.max(w.a.x, w.b.x) + WALL_CULL_PAD,
    minY: Math.min(w.a.y, w.b.y) - WALL_CULL_PAD,
    maxY: Math.max(w.a.y, w.b.y) + WALL_CULL_PAD,
  }
}

function intersects(a, b) {
  return a.maxX >= b.minX && a.minX <= b.maxX && a.maxY >= b.minY && a.minY <= b.maxY
}

function aabbWithinGap(a, b, maxGap) {
  const dx = a.maxX < b.minX ? b.minX - a.maxX : b.maxX < a.minX ? a.minX - b.maxX : 0
  if (dx >= maxGap) return false
  const dy = a.maxY < b.minY ? b.minY - a.maxY : b.maxY < a.minY ? a.minY - b.maxY : 0
  if (dy >= maxGap) return false
  return dx * dx + dy * dy < maxGap * maxGap
}

function rectsOverlap(a, b, margin = 0) {
  return (
    a.left < b.right + margin &&
    a.right + margin > b.left &&
    a.top < b.bottom + margin &&
    a.bottom + margin > b.top
  )
}

function upperBoundMinX(sorted, limit) {
  let lo = 0
  let hi = sorted.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (sorted[mid].minX < limit) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}

function buildSortedWalls(walls, vp) {
  if (!Array.isArray(walls) || walls.length === 0) return { items: [], prefixMaxX: [] }
  const items = []
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i]
    if (!w?.locked) continue
    const b = wallBounds(w)
    if (!intersects(b, vp)) continue
    items.push({ w, ...b })
  }
  items.sort((a, b) => a.minX - b.minX)
  const prefixMaxX = new Array(items.length)
  let maxRight = -Infinity
  for (let i = 0; i < items.length; i++) {
    if (items[i].maxX > maxRight) maxRight = items[i].maxX
    prefixMaxX[i] = maxRight
  }
  return { items, prefixMaxX }
}

function measurePair(o, target, isWall, pairKey, seen, out) {
  if (seen.has(pairKey)) return
  seen.add(pairKey)
  const res = gap(o, target)
  if (!res || !Number.isFinite(res.distance)) return
  if (res.distance < -GAP_EPS || res.distance >= MAX_GAP_IN) return
  if (
    !Number.isFinite(res.ax) ||
    !Number.isFinite(res.ay) ||
    !Number.isFinite(res.bx) ||
    !Number.isFinite(res.by)
  ) {
    return
  }
  const distance = res.distance <= GAP_EPS ? 0 : res.distance
  out.push({
    pairKey,
    o,
    target,
    isWall,
    distance,
    flush: distance === 0,
    ax: res.ax,
    ay: res.ay,
    bx: res.bx,
    by: res.by,
    nx: res.nx,
    ny: res.ny,
  })
}

function collectGuides(plan, activeIds, vp) {
  const objects = plan?.objects
  if (!Array.isArray(objects) || objects.length === 0) return []
  const alwaysAll = activeIds === null
  if (!alwaysAll && activeIds.size === 0) return []

  const objEntries = []
  let activeCount = 0
  for (let i = 0; i < objects.length; i++) {
    const o = objects[i]
    if (!o || !o.id) continue
    const b = objectBounds(o)
    if (!intersects(b, vp)) continue
    const active = alwaysAll || activeIds.has(o.id)
    if (active) activeCount++
    objEntries.push({ o, active, ...b })
  }
  if (activeCount === 0) return []

  objEntries.sort((a, b) => a.minX - b.minX)
  const wallsIndex = buildSortedWalls(plan?.walls, vp)
  const wallItems = wallsIndex.items
  const wallPrefixMaxX = wallsIndex.prefixMaxX

  const seen = new Set()
  const guides = []

  // Object vs walls (binary search + prefixMaxX prune, zero false negatives).
  if (wallItems.length > 0) {
    for (let i = 0; i < objEntries.length; i++) {
      const a = objEntries[i]
      if (!a.active) continue
      const hi = a.maxX + MAX_GAP_IN
      const lo = a.minX - MAX_GAP_IN
      const end = upperBoundMinX(wallItems, hi)
      for (let j = end; j >= 0; j--) {
        if (wallPrefixMaxX[j] <= lo) break
        const w = wallItems[j]
        if (!aabbWithinGap(a, w, MAX_GAP_IN)) continue
        measurePair(a.o, w.w, true, `${a.o.id}\0W\0${w.w.id}`, seen, guides)
      }
    }
  }

  // Object vs object (sorted by minX; deduplicated canonical pairs).
  for (let i = 0; i < objEntries.length; i++) {
    const a = objEntries[i]
    const hi = a.maxX + MAX_GAP_IN
    for (let j = i + 1; j < objEntries.length; j++) {
      const b = objEntries[j]
      if (b.minX >= hi) break
      if (!a.active && !b.active) continue
      if (!aabbWithinGap(a, b, MAX_GAP_IN)) continue

      let subj = a.o
      let target = b.o
      if (!a.active && b.active) {
        subj = b.o
        target = a.o
      }
      const pairKey = a.o.id < b.o.id ? `${a.o.id}\0O\0${b.o.id}` : `${b.o.id}\0O\0${a.o.id}`
      measurePair(subj, target, false, pairKey, seen, guides)
    }
  }

  return guides
}

function estimateLabelWidth(text) {
  return Math.max(38, Math.ceil(text.length * 7.2 + 16))
}

function buildOffsetCandidates(tx, ty, sx, sy, w, h) {
  const stepT = Math.max(h + 6, Math.abs(tx) * w * 0.5 + Math.abs(ty) * h * 0.5 + 12)
  const stepS = Math.max(w, h) * 0.6 + 8
  // Leave the actual gap and any coincident resize handle clickable.
  const offsets = []
  for (let ring = 1; ring <= 3; ring++) {
    const d = stepT * ring
    offsets.push([tx * d, ty * d], [-tx * d, -ty * d])
  }
  offsets.push(
    [sx * stepS, sy * stepS],
    [-sx * stepS, -sy * stepS],
    [0, -stepT],
    [0, stepT],
    [w * 0.85, 0],
    [-w * 0.85, 0],
    [tx * stepT + sx * stepS * 0.6, ty * stepT + sy * stepS * 0.6],
    [-tx * stepT + sx * stepS * 0.6, -ty * stepT + sy * stepS * 0.6],
    [tx * stepT - sx * stepS * 0.6, ty * stepT - sy * stepS * 0.6],
    [-tx * stepT - sx * stepS * 0.6, -ty * stepT - sy * stepS * 0.6],
  )
  return offsets
}

function layoutGuides(guides, view, vw, vh, unit, editingPairKey) {
  const k = view.k
  const projected = guides.map((g) => {
    const ax = g.ax * k + view.x
    const ay = g.ay * k + view.y
    const bx = g.bx * k + view.x
    const by = g.by * k + view.y
    const mx = (ax + bx) * 0.5
    const my = (ay + by) * 0.5
    const valueText = fmt(g.distance, unit)
    const text = `${valueText} ${unit}`
    return {
      ...g,
      sax: ax,
      say: ay,
      sbx: bx,
      sby: by,
      mx,
      my,
      valueText,
      text,
      lw: estimateLabelWidth(text),
      lh: LABEL_H,
    }
  })

  projected.sort((a, b) => {
    const aEdit = a.pairKey === editingPairKey ? 0 : 1
    const bEdit = b.pairKey === editingPairKey ? 0 : 1
    if (aEdit !== bEdit) return aEdit - bEdit
    if (Math.abs(a.distance - b.distance) > GAP_EPS) return a.distance - b.distance
    return a.pairKey < b.pairKey ? -1 : a.pairKey > b.pairKey ? 1 : 0
  })

  const placedRects = []
  const placed = []

  for (let i = 0; i < projected.length; i++) {
    const p = projected[i]
    const dx = p.sbx - p.sax
    const dy = p.sby - p.say
    const segLen = Math.hypot(dx, dy)
    let sx = 1
    let sy = 0
    if (segLen > 1e-3) {
      sx = dx / segLen
      sy = dy / segLen
    } else {
      const nLen = Math.hypot(p.nx, p.ny)
      if (Number.isFinite(nLen) && nLen > NORMAL_EPS) {
        sx = p.nx / nLen
        sy = p.ny / nLen
      }
    }
    const tx = -sy
    const ty = sx

    const inView = p.mx >= -p.lw && p.mx <= vw + p.lw && p.my >= -p.lh && p.my <= vh + p.lh
    const isEditing = p.pairKey === editingPairKey
    if (!inView && !isEditing) continue

    const w = p.lw
    const h = p.lh
    const minCx = Math.min(vw * 0.5, EDGE_PAD + w * 0.5)
    const maxCx = Math.max(vw * 0.5, vw - EDGE_PAD - w * 0.5)
    const minCy = Math.min(vh * 0.5, EDGE_PAD + h * 0.5)
    const maxCy = Math.max(vh * 0.5, vh - EDGE_PAD - h * 0.5)
    const clampX = (x) => Math.max(minCx, Math.min(maxCx, x))
    const clampY = (y) => Math.max(minCy, Math.min(maxCy, y))

    const offsets = buildOffsetCandidates(tx, ty, sx, sy, w, h)
    let chosen = null
    for (let j = 0; j < offsets.length; j++) {
      const [ox, oy] = offsets[j]
      const cx = clampX(p.mx + ox)
      const cy = clampY(p.my + oy)
      const rect = { left: cx - w * 0.5, right: cx + w * 0.5, top: cy - h * 0.5, bottom: cy + h * 0.5 }
      let overlaps = false
      for (let r = 0; r < placedRects.length; r++) {
        if (rectsOverlap(rect, placedRects[r], LABEL_MARGIN)) {
          overlaps = true
          break
        }
      }
      if (!overlaps) {
        chosen = { cx, cy, rect }
        break
      }
    }

    if (!chosen && !isEditing) continue
    if (!chosen) {
      const cx = clampX(p.mx)
      const cy = clampY(p.my)
      chosen = {
        cx,
        cy,
        rect: { left: cx - w * 0.5, right: cx + w * 0.5, top: cy - h * 0.5, bottom: cy + h * 0.5 },
      }
    }

    placedRects.push(chosen.rect)
    placed.push({
      ...p,
      lx: chosen.cx,
      ly: chosen.cy,
      sx,
      sy,
      tx,
      ty,
      segLen,
      nudged: Math.hypot(chosen.cx - p.mx, chosen.cy - p.my) > LEADER_MIN_PX,
    })
  }

  return placed
}

function snapHalf(v) {
  return Math.round(v) + 0.5
}

function makeSvgEl(tag) {
  return document.createElementNS(SVG_NS, tag)
}

function setLineAttrs(el, x1, y1, x2, y2) {
  el.setAttribute('x1', x1)
  el.setAttribute('y1', y1)
  el.setAttribute('x2', x2)
  el.setAttribute('y2', y2)
}

export function createGuides(canvas, s, commit) {
  const overlay = document.createElement('div')
  overlay.className = 'clearance-overlay'
  const svg = makeSvgEl('svg')
  svg.classList.add('clearance-lines')
  svg.setAttribute('aria-hidden', 'true')
  const labelsLayer = document.createElement('div')
  labelsLayer.className = 'clearance-labels'
  overlay.append(svg, labelsLayer)

  if (canvas.parentElement) {
    canvas.after(overlay)
  }

  const labelNodes = new Map()
  const lineGroups = new Map()
  const guideMap = new Map()
  let lastOverlayKey = ''

  let editing = null
  let editorEl = null
  let inputEl = null
  let unitEl = null
  let closing = false

  function syncOverlayBounds() {
    const parent = overlay.parentElement
    if (!parent) return
    const left = canvas.offsetLeft
    const top = canvas.offsetTop
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    const key = `${left}|${top}|${width}|${height}`
    if (key === lastOverlayKey) return
    lastOverlayKey = key
    if (left === 0 && top === 0 && width === parent.clientWidth && height === parent.clientHeight) {
      overlay.style.left = ''
      overlay.style.top = ''
      overlay.style.width = ''
      overlay.style.height = ''
    } else {
      overlay.style.left = `${left}px`
      overlay.style.top = `${top}px`
      overlay.style.width = `${width}px`
      overlay.style.height = `${height}px`
    }
  }

  function closeEditor(restoreFocus = false) {
    if (!editing && !editorEl) return
    closing = true
    const oldEl = editorEl
    editing = null
    editorEl = null
    inputEl = null
    unitEl = null
    if (oldEl) oldEl.remove()
    closing = false
    if (restoreFocus && typeof canvas.focus === 'function') {
      canvas.focus({ preventScroll: true })
    }
  }

  function cancelEdit(restoreFocus = false) {
    closeEditor(restoreFocus)
    update()
  }

  function findObject(id) {
    return Array.isArray(s?.plan?.objects) ? s.plan.objects.find((o) => o && o.id === id) : null
  }

  function findTarget(id, isWall) {
    const list = isWall ? s?.plan?.walls : s?.plan?.objects
    return Array.isArray(list) ? list.find((t) => t && t.id === id) : null
  }

  function applyEdit() {
    if (!editing || !inputEl) return
    const raw = inputEl.value.trim()
    const val = Number(raw)
    const edit = editing
    if (raw === '' || !Number.isFinite(val) || val < 0) {
      closeEditor(true)
      update()
      return
    }

    const o = findObject(edit.objectId)
    const target = findTarget(edit.targetId, edit.isWall)
    if (!o || !target) {
      closeEditor(true)
      update()
      return
    }

    const res = gap(o, target)
    if (!res || !Number.isFinite(res.distance) || res.distance < -GAP_EPS) {
      closeEditor(true)
      update()
      return
    }

    const nLen = Math.hypot(res.nx, res.ny)
    if (!Number.isFinite(nLen) || nLen < NORMAL_EPS) {
      closeEditor(true)
      update()
      return
    }

    const nx = res.nx / nLen
    const ny = res.ny / nLen
    const desiredGapIn = val / factor(edit.unit)
    const delta = desiredGapIn - res.distance

    if (Math.abs(delta) <= CHANGE_EPS) {
      closeEditor(true)
      update()
      return
    }

    const desired = { x: o.x + nx * delta, y: o.y + ny * delta }
    if (!Number.isFinite(desired.x) || !Number.isFinite(desired.y)) {
      closeEditor(true)
      update()
      return
    }

    const next = move(o, desired, s.plan, { snap: 0, autoRotate: false, slide: false })
    if (!next || !Number.isFinite(next.x) || !Number.isFinite(next.y)) {
      closeEditor(true)
      update()
      return
    }

    const dPos = Math.hypot(next.x - o.x, next.y - o.y)
    const dAngle = Number.isFinite(next.angle) ? Math.abs(next.angle - (o.angle || 0)) : 0
    if (dPos <= CHANGE_EPS && dAngle <= CHANGE_EPS) {
      closeEditor(true)
      update()
      return
    }

    o.x = next.x
    o.y = next.y
    if (Number.isFinite(next.angle)) o.angle = next.angle
    s.selected = o.id
    s.selection = [o.id]

    closeEditor(true)
    if (typeof commit === 'function') commit()
    update()
  }

  function ensureEditorElements(unit) {
    if (!editorEl) {
      editorEl = document.createElement('div')
      editorEl.className = 'clearance-editor'
      inputEl = document.createElement('input')
      inputEl.type = 'number'
      inputEl.step = 'any'
      inputEl.min = '0'
      inputEl.className = 'clearance-input'
      unitEl = document.createElement('span')
      unitEl.className = 'clearance-unit'
      editorEl.append(inputEl, unitEl)

      const stop = (e) => e.stopPropagation()
      for (const evt of ['pointerdown', 'mousedown', 'click', 'dblclick', 'keyup', 'keypress']) {
        editorEl.addEventListener(evt, stop)
      }
      inputEl.addEventListener('keydown', (e) => {
        e.stopPropagation()
        if (e.key === 'Enter') {
          e.preventDefault()
          applyEdit()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          cancelEdit(true)
        }
      })
      inputEl.addEventListener('blur', () => {
        if (!closing) cancelEdit(false)
      })
      labelsLayer.append(editorEl)
    }
    inputEl.setAttribute('aria-label', `Clearance gap (${unit})`)
    unitEl.textContent = unit
  }

  function openEditor(g) {
    const unit = activeUnit(s)
    closeEditor(false)
    editing = {
      pairKey: g.pairKey,
      objectId: g.o.id,
      targetId: g.target.id,
      isWall: g.isWall,
      unit,
    }
    ensureEditorElements(unit)
    editorEl.style.left = `${g.lx}px`
    editorEl.style.top = `${g.ly}px`
    inputEl.value = g.valueText
    update()
    inputEl.focus()
    inputEl.select()
  }

  function createLineGroup() {
    const g = makeSvgEl('g')
    const leader = makeSvgEl('line')
    leader.classList.add('clearance-leader')
    const casing = makeSvgEl('line')
    casing.classList.add('clearance-casing')
    const stroke = makeSvgEl('line')
    stroke.classList.add('clearance-stroke')
    const tickA = makeSvgEl('line')
    tickA.classList.add('clearance-tick')
    const tickB = makeSvgEl('line')
    tickB.classList.add('clearance-tick')
    const dot = makeSvgEl('circle')
    dot.classList.add('clearance-flush-dot')
    dot.setAttribute('r', '3')
    g.append(leader, casing, stroke, tickA, tickB, dot)
    return { g, leader, casing, stroke, tickA, tickB, dot }
  }

  function updateLineGroup(parts, item) {
    const { leader, casing, stroke, tickA, tickB, dot } = parts
    const horiz = Math.abs(item.say - item.sby) < 0.25 && item.segLen > 1
    const vert = Math.abs(item.sax - item.sbx) < 0.25 && item.segLen > 1
    const ax = vert ? snapHalf(item.sax) : item.sax
    const ay = horiz ? snapHalf(item.say) : item.say
    const bx = vert ? snapHalf(item.sbx) : item.sbx
    const by = horiz ? snapHalf(item.sby) : item.sby

    if (item.flush || item.segLen < 1.5) {
      casing.style.display = 'none'
      stroke.style.display = 'none'
      tickB.style.display = 'none'
      const mx = item.mx
      const my = item.my
      setLineAttrs(
        tickA,
        mx - item.tx * TICK_HALF,
        my - item.ty * TICK_HALF,
        mx + item.tx * TICK_HALF,
        my + item.ty * TICK_HALF,
      )
      tickA.style.display = ''
      dot.setAttribute('cx', mx)
      dot.setAttribute('cy', my)
      dot.style.display = ''
    } else {
      dot.style.display = 'none'
      casing.style.display = ''
      stroke.style.display = ''
      tickA.style.display = ''
      tickB.style.display = ''
      setLineAttrs(casing, ax, ay, bx, by)
      setLineAttrs(stroke, ax, ay, bx, by)
      setLineAttrs(
        tickA,
        ax - item.tx * TICK_HALF,
        ay - item.ty * TICK_HALF,
        ax + item.tx * TICK_HALF,
        ay + item.ty * TICK_HALF,
      )
      setLineAttrs(
        tickB,
        bx - item.tx * TICK_HALF,
        by - item.ty * TICK_HALF,
        bx + item.tx * TICK_HALF,
        by + item.ty * TICK_HALF,
      )
    }

    if (item.nudged) {
      setLineAttrs(leader, item.mx, item.my, item.lx, item.ly)
      leader.style.display = ''
    } else {
      leader.style.display = 'none'
    }
  }

  function createLabelNode(pairKey) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'clearance-label'
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      e.stopPropagation()
    })
    btn.addEventListener('mousedown', (e) => {
      e.stopPropagation()
    })
    btn.addEventListener('dblclick', (e) => {
      e.stopPropagation()
    })
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.stopPropagation()
      }
    })
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      const current = guideMap.get(pairKey)
      if (current) openEditor(current)
    })
    return btn
  }

  function clearAll() {
    if (lineGroups.size) {
      for (const parts of lineGroups.values()) parts.g.remove()
      lineGroups.clear()
    }
    if (labelNodes.size) {
      for (const btn of labelNodes.values()) btn.remove()
      labelNodes.clear()
    }
    guideMap.clear()
  }

  function update() {
    if (!canvas.parentElement) return
    if (!overlay.isConnected) canvas.after(overlay)
    syncOverlayBounds()

    const vw = canvas.clientWidth
    const vh = canvas.clientHeight
    const view = s?.view
    const k = view?.k
    if (!s?.plan || !view || !Number.isFinite(k) || k <= 0 || vw <= 0 || vh <= 0) {
      if (editing) closeEditor(false)
      clearAll()
      return
    }

    const unit = activeUnit(s)
    const activeIds = getActiveIds(s)

    if (editing) {
      const o = findObject(editing.objectId)
      const target = findTarget(editing.targetId, editing.isWall)
      const stillEligible =
        o &&
        target &&
        editing.unit === unit &&
        (activeIds === null || activeIds.has(o.id) || (!editing.isWall && activeIds.has(target.id)))
      if (!stillEligible) closeEditor(false)
    }

    if (activeIds !== null && activeIds.size === 0) {
      clearAll()
      return
    }

    const padWorld = MAX_GAP_IN + VIEW_PAD_PX / k
    const vp = {
      minX: -view.x / k - padWorld,
      minY: -view.y / k - padWorld,
      maxX: (vw - view.x) / k + padWorld,
      maxY: (vh - view.y) / k + padWorld,
    }

    const rawGuides = collectGuides(s.plan, activeIds, vp)
    // Always mode can show a pair in either order. Edit the selected side.
    if (!activeIds && s.selected)
      for (const g of rawGuides) {
        if (!g.isWall && g.target.id === s.selected) {
          const other = g.o
          g.o = g.target
          g.target = other
          g.nx *= -1
          g.ny *= -1
        }
      }
    if (rawGuides.length === 0) {
      if (editing) closeEditor(false)
      clearAll()
      return
    }

    const placed = layoutGuides(rawGuides, view, vw, vh, unit, editing ? editing.pairKey : null)
    const nextKeys = new Set()
    guideMap.clear()

    let editingPlaced = null
    for (let i = 0; i < placed.length; i++) {
      const item = placed[i]
      const key = item.pairKey
      nextKeys.add(key)
      guideMap.set(key, item)

      let parts = lineGroups.get(key)
      if (!parts) {
        parts = createLineGroup()
        lineGroups.set(key, parts)
        svg.append(parts.g)
      }
      updateLineGroup(parts, item)

      let btn = labelNodes.get(key)
      if (!btn) {
        btn = createLabelNode(key)
        labelNodes.set(key, btn)
        labelsLayer.append(btn)
      }
      btn.style.left = `${item.lx}px`
      btn.style.top = `${item.ly}px`
      if (btn.textContent !== item.text) btn.textContent = item.text
      btn.classList.toggle('is-flush', item.flush)
      btn.dataset.pair = key
      btn.dataset.objectId = item.o.id
      btn.dataset.targetId = item.target.id
      btn.dataset.gap = item.valueText
      btn.dataset.unit = unit
      btn.dataset.flush = item.flush ? 'true' : 'false'

      if (editing && key === editing.pairKey) {
        editingPlaced = item
        btn.hidden = true
      } else {
        btn.hidden = false
      }
    }

    for (const [key, parts] of lineGroups) {
      if (!nextKeys.has(key)) {
        parts.g.remove()
        lineGroups.delete(key)
      }
    }
    for (const [key, btn] of labelNodes) {
      if (!nextKeys.has(key)) {
        btn.remove()
        labelNodes.delete(key)
      }
    }

    if (editing) {
      if (!editingPlaced) {
        closeEditor(false)
      } else if (editorEl) {
        editorEl.style.left = `${editingPlaced.lx}px`
        editorEl.style.top = `${editingPlaced.ly}px`
      }
    }
  }

  return update
}
