// Canvas interaction handlers for FloorPlanner (infinite CSS-pixel canvas).
// Coordinates: screen = world * view.k + view.{x,y}; world units in inches.
// Objects are center-positioned with clockwise degrees; connected wall endpoints share equal coords.

const METER_INCHES = 1 / 0.0254;
const METRIC_GRID_STEP = 0.01 * METER_INCHES; // 1 cm in inches
const IMPERIAL_GRID_STEP = 0.5; // 0.5 in

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 200;

const HANDLE_HIT_PX = 11;
const WALL_HIT_PX = 8;
const ROTATE_HANDLE_OFFSET_PX = 26;
const ENDPOINT_SNAP_PX = 12;
const EDGE_SNAP_PX = 9;
const ORTHO_SNAP_PX = 6;
const ORTHO_MAX_TAN = Math.tan((4 * Math.PI) / 180);
const DRAG_THRESHOLD_PX = 2;
const COORD_EPS = 1e-4;
const MIN_OBJ_SIZE_IN = 0.5;

const CORNERS = [
  { sx: -1, sy: -1 },
  { sx: 1, sy: -1 },
  { sx: 1, sy: 1 },
  { sx: -1, sy: 1 },
];

function degToRad(deg) {
  return ((deg || 0) * Math.PI) / 180;
}

function gridStep(s) {
  return s.unit === 'm' ? METRIC_GRID_STEP : IMPERIAL_GRID_STEP;
}

function snapCoord(value, step) {
  const v = Math.round(value / step) * step;
  return Object.is(v, -0) ? 0 : v;
}

function samePoint(a, b, eps = COORD_EPS) {
  return Math.abs(a.x - b.x) <= eps && Math.abs(a.y - b.y) <= eps;
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function screenToWorld(s, sx, sy) {
  const k = s.view.k || 1;
  return {
    x: (sx - s.view.x) / k,
    y: (sy - s.view.y) / k,
  };
}

function worldToScreen(s, wx, wy) {
  const k = s.view.k || 1;
  return {
    x: wx * k + s.view.x,
    y: wy * k + s.view.y,
  };
}

function localToWorld(obj, lx, ly) {
  const r = degToRad(obj.angle);
  const c = Math.cos(r);
  const sn = Math.sin(r);
  return {
    x: obj.x + lx * c - ly * sn,
    y: obj.y + lx * sn + ly * c,
  };
}

function worldToLocal(obj, wx, wy) {
  const r = degToRad(obj.angle);
  const c = Math.cos(r);
  const sn = Math.sin(r);
  const dx = wx - obj.x;
  const dy = wy - obj.y;
  return {
    x: dx * c + dy * sn,
    y: -dx * sn + dy * c,
  };
}

function objectCorners(obj) {
  const hw = obj.w / 2;
  const hh = obj.h / 2;
  return CORNERS.map(({ sx, sy }) => localToWorld(obj, sx * hw, sy * hh));
}

function rotationHandleWorld(obj, k) {
  const scale = k || 1;
  return localToWorld(obj, 0, -obj.h / 2 - ROTATE_HANDLE_OFFSET_PX / scale);
}

function closestPointOnSegment(p, a, b) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len2 = abx * abx + aby * aby;
  if (len2 < 1e-12) {
    return { x: a.x, y: a.y, t: 0, d: dist(p, a) };
  }
  let t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const x = a.x + abx * t;
  const y = a.y + aby * t;
  return { x, y, t, d: Math.hypot(p.x - x, p.y - y) };
}

function closestPointOnEllipseLocal(lx, ly, rx, ry) {
  const ax = Math.max(1e-6, rx);
  const ay = Math.max(1e-6, ry);
  if (Math.abs(ax - ay) < 1e-6) {
    const len = Math.hypot(lx, ly);
    if (len < 1e-9) return { x: ax, y: 0, d: ax };
    const x = (lx * ax) / len;
    const y = (ly * ax) / len;
    return { x, y, d: Math.abs(len - ax) };
  }
  const px = Math.abs(lx);
  const py = Math.abs(ly);
  let t = Math.atan2(py * ax, px * ay);
  const diff = ay * ay - ax * ax;
  for (let i = 0; i < 6; i++) {
    const ct = Math.cos(t);
    const st = Math.sin(t);
    const f1 = diff * st * ct + px * ax * st - py * ay * ct;
    const f2 = diff * (ct * ct - st * st) + px * ax * ct + py * ay * st;
    if (Math.abs(f2) < 1e-12) break;
    t -= f1 / f2;
    if (t < 0) t = 0;
    else if (t > Math.PI / 2) t = Math.PI / 2;
  }
  const cx = (lx < 0 ? -1 : 1) * ax * Math.cos(t);
  const cy = (ly < 0 ? -1 : 1) * ay * Math.sin(t);
  return { x: cx, y: cy, d: Math.hypot(lx - cx, ly - cy) };
}

function hitTestObject(obj, worldPt, k) {
  const local = worldToLocal(obj, worldPt.x, worldPt.y);
  const pad = 4 / (k || 1);
  const hw = Math.max(obj.w / 2, obj.w * k < 8 ? pad : 0);
  const hh = Math.max(obj.h / 2, obj.h * k < 8 ? pad : 0);
  if (hw <= 0 || hh <= 0) return false;
  if (obj.type === 'circle') {
    const nx = local.x / hw;
    const ny = local.y / hh;
    return nx * nx + ny * ny <= 1;
  }
  return Math.abs(local.x) <= hw && Math.abs(local.y) <= hh;
}

function getWalls(s) {
  return (s.plan && s.plan.walls) || [];
}

function getObjects(s) {
  return (s.plan && s.plan.objects) || [];
}

function findSelectedObject(s) {
  if (s.selected == null) return null;
  return getObjects(s).find((o) => o.id === s.selected) || null;
}

function findSelectedWall(s) {
  if (s.selected == null) return null;
  return getWalls(s).find((w) => w.id === s.selected) || null;
}

function hitTestSelectedHandles(s, screenPt) {
  const k = s.view.k || 1;
  const obj = findSelectedObject(s);
  if (obj) {
    let best = null;
    const rotWorld = rotationHandleWorld(obj, k);
    const rotScreen = worldToScreen(s, rotWorld.x, rotWorld.y);
    const rotDist = dist(screenPt, rotScreen);
    if (rotDist <= HANDLE_HIT_PX) {
      best = { kind: 'rotate', obj, d: rotDist };
    }

    const corners = objectCorners(obj);
    for (let i = 0; i < corners.length; i++) {
      const cs = worldToScreen(s, corners[i].x, corners[i].y);
      const d = dist(screenPt, cs);
      if (d <= HANDLE_HIT_PX && (!best || d < best.d)) {
        best = { kind: 'resize', obj, corner: CORNERS[i], d };
      }
    }
    if (best) return best;
  }

  const wall = findSelectedWall(s);
  if (wall) {
    const sa = worldToScreen(s, wall.a.x, wall.a.y);
    const sb = worldToScreen(s, wall.b.x, wall.b.y);
    const da = dist(screenPt, sa);
    const db = dist(screenPt, sb);
    let best = null;
    if (da <= HANDLE_HIT_PX) best = { kind: 'wallEnd', wall, end: 'a', d: da };
    if (db <= HANDLE_HIT_PX && (!best || db < best.d)) {
      best = { kind: 'wallEnd', wall, end: 'b', d: db };
    }
    if (best) return best;
  }

  return null;
}

function hitTestScene(s, screenPt, worldPt) {
  const k = s.view.k || 1;
  const objects = getObjects(s);
  for (let i = objects.length - 1; i >= 0; i--) {
    if (hitTestObject(objects[i], worldPt, k)) {
      return { kind: 'object', obj: objects[i] };
    }
  }

  const wallTol = WALL_HIT_PX / k;
  const walls = getWalls(s);
  let bestWall = null;
  let bestDist = wallTol;
  for (let i = 0; i < walls.length; i++) {
    const res = closestPointOnSegment(worldPt, walls[i].a, walls[i].b);
    if (res.d <= bestDist) {
      bestDist = res.d;
      bestWall = walls[i];
    }
  }
  if (bestWall) {
    return { kind: 'wall', wall: bestWall };
  }
  return null;
}

function findWallEndpointSnap(s, raw, excludePoints) {
  const k = s.view.k || 1;
  const maxDist = ENDPOINT_SNAP_PX / k;
  let best = null;
  let bestD = maxDist;
  const walls = getWalls(s);
  for (let i = 0; i < walls.length; i++) {
    const pts = [walls[i].a, walls[i].b];
    for (let j = 0; j < 2; j++) {
      const ep = pts[j];
      if (excludePoints && excludePoints.some((ex) => samePoint(ex, ep))) continue;
      const d = dist(raw, ep);
      if (d <= bestD) {
        bestD = d;
        best = { x: ep.x, y: ep.y };
      }
    }
  }
  return best;
}

function applyOrthoAndGrid(s, raw, anchor, snapOn, shiftKey) {
  const k = s.view.k || 1;
  const step = gridStep(s);
  let x = snapOn ? snapCoord(raw.x, step) : raw.x;
  let y = snapOn ? snapCoord(raw.y, step) : raw.y;
  let guide = null;

  if (anchor) {
    const dx = raw.x - anchor.x;
    const dy = raw.y - anchor.y;
    const rawDistPx = Math.hypot(dx, dy) * k;

    if (shiftKey && rawDistPx > 0.5) {
      if (Math.abs(dx) >= Math.abs(dy)) {
        y = anchor.y;
        guide = 'x';
      } else {
        x = anchor.x;
        guide = 'y';
      }
    } else if (snapOn && rawDistPx >= ORTHO_SNAP_PX) {
      const adx = Math.abs(dx);
      const ady = Math.abs(dy);
      const horizOk = ady * k <= ORTHO_SNAP_PX && ady <= adx * ORTHO_MAX_TAN;
      const vertOk = adx * k <= ORTHO_SNAP_PX && adx <= ady * ORTHO_MAX_TAN;
      if (horizOk && (!vertOk || ady <= adx)) {
        y = anchor.y;
        guide = 'x';
      } else if (vertOk) {
        x = anchor.x;
        guide = 'y';
      }
    }

    if (!guide && snapOn && rawDistPx >= 1) {
      if (Math.abs(y - anchor.y) < 1e-6 && Math.abs(x - anchor.x) > 1e-4) {
        y = anchor.y;
        guide = 'x';
      } else if (Math.abs(x - anchor.x) < 1e-6 && Math.abs(y - anchor.y) > 1e-4) {
        x = anchor.x;
        guide = 'y';
      }
    }
  }

  return { point: { x, y }, guide };
}

function guideForPoint(point, anchor) {
  if (!anchor) return null;
  const dx = Math.abs(point.x - anchor.x);
  const dy = Math.abs(point.y - anchor.y);
  if (dy <= COORD_EPS && dx > COORD_EPS) return 'x';
  if (dx <= COORD_EPS && dy > COORD_EPS) return 'y';
  return null;
}

function snapWallPoint(s, raw, anchor, snapOn, shiftKey, excludePoints) {
  if (snapOn) {
    const ep = findWallEndpointSnap(s, raw, excludePoints);
    if (ep) {
      return { point: ep, guide: guideForPoint(ep, anchor) };
    }
  }
  return applyOrthoAndGrid(s, raw, anchor, snapOn, shiftKey);
}

function intersectSegmentWithOrtho(a, b, axis, value) {
  if (axis === 'x') {
    // Horizontal line y = value
    const dy = b.y - a.y;
    if (Math.abs(dy) < 1e-9) return null;
    const t = (value - a.y) / dy;
    if (t < 0 || t > 1) return null;
    return { x: a.x + (b.x - a.x) * t, y: value };
  }
  // Vertical line x = value
  const dx = b.x - a.x;
  if (Math.abs(dx) < 1e-9) return null;
  const t = (value - a.x) / dx;
  if (t < 0 || t > 1) return null;
  return { x: value, y: a.y + (b.y - a.y) * t };
}

function snapMeasurePoint(s, raw, anchor, snapOn, shiftKey) {
  if (!snapOn) {
    return applyOrthoAndGrid(s, raw, anchor, false, shiftKey);
  }

  const k = s.view.k || 1;
  const ptTol = ENDPOINT_SNAP_PX / k;
  const edgeTol = EDGE_SNAP_PX / k;

  // Priority 1: point snaps (wall endpoints, rotated rect corners, circle quadrants & center)
  let bestPt = null;
  let bestPtDist = ptTol;

  const walls = getWalls(s);
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    const da = dist(raw, w.a);
    if (da <= bestPtDist) {
      bestPtDist = da;
      bestPt = { x: w.a.x, y: w.a.y };
    }
    const db = dist(raw, w.b);
    if (db <= bestPtDist) {
      bestPtDist = db;
      bestPt = { x: w.b.x, y: w.b.y };
    }
  }

  const objects = getObjects(s);
  for (let i = 0; i < objects.length; i++) {
    const obj = objects[i];
    if (obj.type === 'circle') {
      const hw = obj.w / 2;
      const hh = obj.h / 2;
      const pts = [
        { x: obj.x, y: obj.y },
        localToWorld(obj, hw, 0),
        localToWorld(obj, -hw, 0),
        localToWorld(obj, 0, hh),
        localToWorld(obj, 0, -hh),
      ];
      for (let j = 0; j < pts.length; j++) {
        const d = dist(raw, pts[j]);
        if (d <= bestPtDist) {
          bestPtDist = d;
          bestPt = pts[j];
        }
      }
    } else {
      const corners = objectCorners(obj);
      for (let j = 0; j < corners.length; j++) {
        const d = dist(raw, corners[j]);
        if (d <= bestPtDist) {
          bestPtDist = d;
          bestPt = corners[j];
        }
      }
    }
  }

  if (bestPt) {
    return { point: bestPt, guide: guideForPoint(bestPt, anchor) };
  }

  // Priority 2: edge / curve snaps (wall segments, rotated rect edges, rotated circle/ellipse boundary)
  let bestEdge = null;
  let bestEdgeDist = edgeTol;

  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    const res = closestPointOnSegment(raw, w.a, w.b);
    if (res.d <= bestEdgeDist) {
      bestEdgeDist = res.d;
      bestEdge = { point: { x: res.x, y: res.y }, seg: [w.a, w.b] };
    }
  }

  for (let i = 0; i < objects.length; i++) {
    const obj = objects[i];
    if (obj.type === 'circle') {
      const local = worldToLocal(obj, raw.x, raw.y);
      const res = closestPointOnEllipseLocal(local.x, local.y, obj.w / 2, obj.h / 2);
      if (res.d <= bestEdgeDist) {
        bestEdgeDist = res.d;
        bestEdge = { point: localToWorld(obj, res.x, res.y), seg: null };
      }
    } else {
      const corners = objectCorners(obj);
      for (let j = 0; j < 4; j++) {
        const a = corners[j];
        const b = corners[(j + 1) % 4];
        const res = closestPointOnSegment(raw, a, b);
        if (res.d <= bestEdgeDist) {
          bestEdgeDist = res.d;
          bestEdge = { point: { x: res.x, y: res.y }, seg: [a, b] };
        }
      }
    }
  }

  if (bestEdge) {
    // If near-ortho (or Shift) relative to anchor, intersect the ortho line with the snapped segment.
    if (anchor && bestEdge.seg) {
      const ortho = applyOrthoAndGrid(s, raw, anchor, true, shiftKey);
      if (ortho.guide) {
        const val = ortho.guide === 'x' ? anchor.y : anchor.x;
        const inter = intersectSegmentWithOrtho(bestEdge.seg[0], bestEdge.seg[1], ortho.guide, val);
        if (inter && dist(raw, inter) <= ptTol) {
          return { point: inter, guide: ortho.guide };
        }
      }
    }
    return { point: bestEdge.point, guide: guideForPoint(bestEdge.point, anchor) };
  }

  // Priority 3: ortho guide + grid snap
  return applyOrthoAndGrid(s, raw, anchor, true, shiftKey);
}

function resizeCursorForCorner(obj, corner) {
  const rad = degToRad(obj.angle);
  const c = Math.cos(rad);
  const sn = Math.sin(rad);
  const vx = corner.sx * c - corner.sy * sn;
  const vy = corner.sx * sn + corner.sy * c;
  const deg = ((Math.atan2(vy, vx) * 180) / Math.PI + 180) % 180;
  if (deg < 22.5 || deg >= 157.5) return 'ew-resize';
  if (deg < 67.5) return 'nwse-resize';
  if (deg < 112.5) return 'ns-resize';
  return 'nesw-resize';
}

function isEditableTarget(target) {
  if (!target || typeof target !== 'object') return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName ? String(target.tagName).toUpperCase() : '';
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export function bind(canvas, s, api) {
  let spaceDown = false;
  let measureLocked = false;
  let action = null; // active pointer drag/pan state

  function setCursorStyle(value) {
    if (canvas && canvas.style) {
      canvas.style.cursor = value;
    }
  }

  function eventScreenPoint(e) {
    const rect = canvas.getBoundingClientRect
      ? canvas.getBoundingClientRect()
      : { left: 0, top: 0 };
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }

  function syncMeasureLock() {
    if (s.tool !== 'measure' || !s.start || !s.end) {
      measureLocked = false;
    }
  }

  function updateIdleCursor(screenPt, worldPt) {
    if (action) {
      if (action.kind === 'pan' || action.kind === 'rotate') {
        setCursorStyle('grabbing');
      } else if (action.kind === 'resize') {
        setCursorStyle(resizeCursorForCorner(action.obj, action.corner));
      } else {
        setCursorStyle('move');
      }
      return;
    }
    if (spaceDown || s.tool === 'pan') {
      setCursorStyle('grab');
      return;
    }
    if (s.tool === 'select') {
      if (screenPt && worldPt) {
        const handle = hitTestSelectedHandles(s, screenPt);
        if (handle) {
          if (handle.kind === 'rotate') setCursorStyle('grab');
          else if (handle.kind === 'resize') setCursorStyle(resizeCursorForCorner(handle.obj, handle.corner));
          else setCursorStyle('move');
          return;
        }
        const hit = hitTestScene(s, screenPt, worldPt);
        if (hit) {
          setCursorStyle(hit.kind === 'object' ? 'move' : 'pointer');
          return;
        }
      }
      setCursorStyle('default');
      return;
    }
    setCursorStyle('crosshair');
  }

  function revertActiveEdit() {
    if (!action) return false;
    if (action.kind === 'moveObj') {
      action.obj.x = action.origX;
      action.obj.y = action.origY;
    } else if (action.kind === 'resize') {
      action.obj.x = action.orig.x;
      action.obj.y = action.orig.y;
      action.obj.w = action.orig.w;
      action.obj.h = action.orig.h;
    } else if (action.kind === 'rotate') {
      action.obj.angle = action.origAngle;
    } else if (action.kind === 'wallEnd') {
      for (let i = 0; i < action.connected.length; i++) {
        const entry = action.connected[i];
        entry.wall[entry.end].x = entry.orig.x;
        entry.wall[entry.end].y = entry.orig.y;
      }
    } else {
      return false;
    }
    releaseCapture(action.pointerId);
    action = null;
    api.draw();
    return true;
  }

  function finishOrSelect(allowDeselect) {
    syncMeasureLock();
    if (revertActiveEdit()) {
      updateIdleCursor(null, null);
      return;
    }
    if (s.start != null || s.end != null) {
      s.start = null;
      s.end = null;
      s.guide = null;
      measureLocked = false;
      api.tool('select');
      return;
    }
    if (s.tool !== 'select') {
      measureLocked = false;
      api.tool('select');
      updateIdleCursor(null, null);
      return;
    }
    if (allowDeselect && s.selected != null) {
      s.selected = null;
      api.refresh();
      api.draw();
    }
  }

  function capturePointer(pointerId) {
    if (pointerId == null || !canvas.setPointerCapture) return;
    try {
      canvas.setPointerCapture(pointerId);
    } catch {
      // Ignore synthetic/non-active pointer capture failures.
    }
  }

  function releaseCapture(pointerId) {
    if (pointerId == null || !canvas.releasePointerCapture) return;
    try {
      canvas.releasePointerCapture(pointerId);
    } catch {
      // Ignore if pointer was not captured.
    }
  }

  function onPointerDown(e) {
    syncMeasureLock();
    const screenPt = eventScreenPoint(e);
    const rawWorld = screenToWorld(s, screenPt.x, screenPt.y);

    // Right click: finish active wall/tape or switch to select tool.
    if (e.button === 2) {
      e.preventDefault();
      finishOrSelect(false);
      return;
    }

    // Ignore secondary drags while another pointer action is active.
    if (action) return;

    // Middle mouse, Space+left, or Pan tool: pan view.
    if (e.button === 1 || (e.button === 0 && (spaceDown || s.tool === 'pan'))) {
      e.preventDefault();
      action = {
        kind: 'pan',
        pointerId: e.pointerId,
        startScreen: screenPt,
        startView: { x: s.view.x, y: s.view.y },
      };
      capturePointer(e.pointerId);
      setCursorStyle('grabbing');
      return;
    }

    if (e.button !== 0) return;

    const snapOn = Boolean(s.snap) && !e.altKey;

    if (s.tool === 'wall') {
      const exclude = s.start ? [s.start] : null;
      const { point, guide } = snapWallPoint(s, rawWorld, s.start, snapOn, e.shiftKey, exclude);
      s.cursor = point;
      if (!s.start) {
        s.start = { x: point.x, y: point.y };
        s.end = { x: point.x, y: point.y };
        s.guide = null;
        api.draw();
      } else {
        if (dist(s.start, point) > COORD_EPS) {
          getWalls(s).push({
            id: api.id(),
            a: { x: s.start.x, y: s.start.y },
            b: { x: point.x, y: point.y },
          });
          s.start = { x: point.x, y: point.y };
          s.end = { x: point.x, y: point.y };
          s.guide = null;
          api.commit();
        } else {
          s.guide = guide;
          api.draw();
        }
      }
      return;
    }

    if (s.tool === 'measure') {
      const anchor = s.start && !measureLocked ? s.start : null;
      const { point } = snapMeasurePoint(s, rawWorld, anchor, snapOn, e.shiftKey);
      s.cursor = point;
      if (!s.start || measureLocked) {
        s.start = { x: point.x, y: point.y };
        s.end = { x: point.x, y: point.y };
        s.guide = null;
        measureLocked = false;
      } else {
        s.end = { x: point.x, y: point.y };
        s.guide = null;
        measureLocked = true;
      }
      api.draw();
      return;
    }

    if (s.tool === 'rect' || s.tool === 'circle' || s.tool === 'place') {
      const step = gridStep(s);
      const pt = snapOn
        ? { x: snapCoord(rawWorld.x, step), y: snapCoord(rawWorld.y, step) }
        : { x: rawWorld.x, y: rawWorld.y };
      s.cursor = pt;
      api.place(pt);
      return;
    }

    if (s.tool === 'select') {
      // 1. Selected item handles take priority.
      const handle = hitTestSelectedHandles(s, screenPt);
      if (handle) {
        if (handle.kind === 'rotate') {
          action = {
            kind: 'rotate',
            pointerId: e.pointerId,
            obj: handle.obj,
            origAngle: handle.obj.angle || 0,
            startScreen: screenPt,
            started: false,
          };
          capturePointer(e.pointerId);
          setCursorStyle('grabbing');
          return;
        }

        if (handle.kind === 'resize') {
          const obj = handle.obj;
          const { sx, sy } = handle.corner;
          const anchorWorld = localToWorld(obj, (-sx * obj.w) / 2, (-sy * obj.h) / 2);
          action = {
            kind: 'resize',
            pointerId: e.pointerId,
            obj,
            corner: handle.corner,
            orig: { x: obj.x, y: obj.y, w: obj.w, h: obj.h },
            anchorWorld,
            rad: degToRad(obj.angle),
            startScreen: screenPt,
            started: false,
          };
          capturePointer(e.pointerId);
          setCursorStyle(resizeCursorForCorner(obj, handle.corner));
          return;
        }

        if (handle.kind === 'wallEnd') {
          const pt = handle.wall[handle.end];
          const origPt = { x: pt.x, y: pt.y };
          const anchor = handle.end === 'a' ? handle.wall.b : handle.wall.a;
          const connected = [];
          const walls = getWalls(s);
          for (let i = 0; i < walls.length; i++) {
            const w = walls[i];
            if (samePoint(w.a, origPt)) {
              connected.push({ wall: w, end: 'a', orig: { x: w.a.x, y: w.a.y } });
            }
            if (samePoint(w.b, origPt)) {
              connected.push({ wall: w, end: 'b', orig: { x: w.b.x, y: w.b.y } });
            }
          }
          action = {
            kind: 'wallEnd',
            pointerId: e.pointerId,
            wall: handle.wall,
            end: handle.end,
            origPt,
            anchor: { x: anchor.x, y: anchor.y },
            connected,
            startScreen: screenPt,
            started: false,
          };
          capturePointer(e.pointerId);
          setCursorStyle('move');
          return;
        }
      }

      // 2. Scene objects & walls.
      const hit = hitTestScene(s, screenPt, rawWorld);
      if (hit && hit.kind === 'object') {
        const selectionChanged = s.selected !== hit.obj.id;
        s.selected = hit.obj.id;
        action = {
          kind: 'moveObj',
          pointerId: e.pointerId,
          obj: hit.obj,
          origX: hit.obj.x,
          origY: hit.obj.y,
          startWorld: rawWorld,
          startScreen: screenPt,
          started: false,
        };
        capturePointer(e.pointerId);
        setCursorStyle('move');
        if (selectionChanged) {
          api.refresh();
          api.draw();
        }
        return;
      }

      if (hit && hit.kind === 'wall') {
        if (s.selected !== hit.wall.id) {
          s.selected = hit.wall.id;
          api.refresh();
          api.draw();
        }
        return;
      }

      // 3. Empty canvas clears selection.
      if (s.selected != null) {
        s.selected = null;
        api.refresh();
        api.draw();
      }
    }
  }

  function onPointerMove(e) {
    syncMeasureLock();
    const screenPt = eventScreenPoint(e);
    const rawWorld = screenToWorld(s, screenPt.x, screenPt.y);
    const snapOn = Boolean(s.snap) && !e.altKey;

    if (action) {
      if (action.pointerId != null && e.pointerId != null && action.pointerId !== e.pointerId) {
        return;
      }

      if (action.kind === 'pan') {
        s.view.x = action.startView.x + (screenPt.x - action.startScreen.x);
        s.view.y = action.startView.y + (screenPt.y - action.startScreen.y);
        s.cursor = screenToWorld(s, screenPt.x, screenPt.y);
        api.draw();
        return;
      }

      if (!action.started) {
        if (dist(screenPt, action.startScreen) < DRAG_THRESHOLD_PX) {
          return;
        }
        action.started = true;
      }

      s.cursor = rawWorld;

      if (action.kind === 'moveObj') {
        const step = gridStep(s);
        let dx = rawWorld.x - action.startWorld.x;
        let dy = rawWorld.y - action.startWorld.y;
        if (e.shiftKey) {
          if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        let nx = action.origX + dx;
        let ny = action.origY + dy;
        if (snapOn) {
          nx = snapCoord(nx, step);
          ny = snapCoord(ny, step);
        }
        action.obj.x = nx;
        action.obj.y = ny;
        api.draw();
        return;
      }

      if (action.kind === 'resize') {
        const step = gridStep(s);
        const { sx, sy } = action.corner;
        const c = Math.cos(action.rad);
        const sn = Math.sin(action.rad);
        const dx = rawWorld.x - action.anchorWorld.x;
        const dy = rawWorld.y - action.anchorWorld.y;
        const localX = dx * c + dy * sn;
        const localY = -dx * sn + dy * c;
        let newW = sx * localX;
        let newH = sy * localY;
        const minSize = snapOn ? Math.max(step, MIN_OBJ_SIZE_IN) : MIN_OBJ_SIZE_IN;

        if ((action.obj.type === 'circle' || e.shiftKey) && action.orig.h > 0) {
          const aspect = action.orig.w / action.orig.h;
          const rw = Math.max(minSize, newW) / action.orig.w;
          const rh = Math.max(minSize, newH) / action.orig.h;
          if (rw >= rh) {
            newW = snapOn ? snapCoord(Math.max(minSize, newW), step) : Math.max(minSize, newW);
            newH = newW / aspect;
          } else {
            newH = snapOn ? snapCoord(Math.max(minSize, newH), step) : Math.max(minSize, newH);
            newW = newH * aspect;
          }
          if (newW < minSize) {
            newW = minSize;
            newH = newW / aspect;
          }
          if (newH < minSize) {
            newH = minSize;
            newW = newH * aspect;
          }
        } else {
          if (snapOn) {
            newW = snapCoord(newW, step);
            newH = snapCoord(newH, step);
          }
          if (newW < minSize) newW = minSize;
          if (newH < minSize) newH = minSize;
        }

        const halfX = (sx * newW) / 2;
        const halfY = (sy * newH) / 2;
        action.obj.w = newW;
        action.obj.h = newH;
        action.obj.x = action.anchorWorld.x + halfX * c - halfY * sn;
        action.obj.y = action.anchorWorld.y + halfX * sn + halfY * c;
        api.draw();
        return;
      }

      if (action.kind === 'rotate') {
        const dx = rawWorld.x - action.obj.x;
        const dy = rawWorld.y - action.obj.y;
        if (Math.hypot(dx, dy) < 1e-4) return;
        let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
        deg = ((deg % 360) + 360) % 360;
        if (e.shiftKey) {
          deg = Math.round(deg / 15) * 15;
        } else if (snapOn) {
          const nearest45 = Math.round(deg / 45) * 45;
          if (Math.abs(deg - nearest45) <= 3.5) {
            deg = nearest45;
          } else {
            deg = Math.round(deg);
          }
        }
        deg = ((deg % 360) + 360) % 360;
        action.obj.angle = deg;
        api.draw();
        return;
      }

      if (action.kind === 'wallEnd') {
        const exclude = [];
        for (let i = 0; i < action.connected.length; i++) {
          const entry = action.connected[i];
          exclude.push(entry.wall[entry.end]);
          exclude.push(entry.end === 'a' ? entry.wall.b : entry.wall.a);
        }
        const { point } = snapWallPoint(s, rawWorld, action.anchor, snapOn, e.shiftKey, exclude);
        // Prevent collapsing any connected wall to zero length.
        let collapses = false;
        for (let i = 0; i < action.connected.length; i++) {
          const entry = action.connected[i];
          const other = entry.end === 'a' ? entry.wall.b : entry.wall.a;
          if (samePoint(point, other)) {
            collapses = true;
            break;
          }
        }
        if (!collapses) {
          for (let i = 0; i < action.connected.length; i++) {
            const entry = action.connected[i];
            entry.wall[entry.end].x = point.x;
            entry.wall[entry.end].y = point.y;
          }
          s.cursor = point;
          api.draw();
        }
        return;
      }
      return;
    }

    // Idle hover updates per tool.
    if (s.tool === 'wall') {
      const exclude = s.start ? [s.start] : null;
      const { point, guide } = snapWallPoint(s, rawWorld, s.start, snapOn, e.shiftKey, exclude);
      s.cursor = point;
      if (s.start) {
        s.end = { x: point.x, y: point.y };
        s.guide = guide;
      } else {
        s.guide = null;
      }
      updateIdleCursor(screenPt, rawWorld);
      api.draw();
      return;
    }

    if (s.tool === 'measure') {
      const liveAnchor = s.start && !measureLocked ? s.start : null;
      const { point, guide } = snapMeasurePoint(s, rawWorld, liveAnchor, snapOn, e.shiftKey);
      s.cursor = point;
      if (liveAnchor) {
        s.end = { x: point.x, y: point.y };
        s.guide = guide;
      } else {
        s.guide = null;
      }
      updateIdleCursor(screenPt, rawWorld);
      api.draw();
      return;
    }

    if (s.tool === 'rect' || s.tool === 'circle' || s.tool === 'place') {
      const step = gridStep(s);
      s.cursor = snapOn
        ? { x: snapCoord(rawWorld.x, step), y: snapCoord(rawWorld.y, step) }
        : rawWorld;
      updateIdleCursor(screenPt, rawWorld);
      api.draw();
      return;
    }

    s.cursor = rawWorld;
    updateIdleCursor(screenPt, rawWorld);
    api.draw();
  }

  function finishPointerAction(e, cancelled) {
    if (!action) return;
    if (action.pointerId != null && e.pointerId != null && action.pointerId !== e.pointerId) {
      return;
    }

    if (cancelled) {
      if (!revertActiveEdit()) {
        releaseCapture(action.pointerId);
        action = null;
      }
      updateIdleCursor(null, null);
      return;
    }

    const finished = action;
    releaseCapture(finished.pointerId);
    action = null;

    let changed = false;
    if (finished.started) {
      if (finished.kind === 'moveObj') {
        changed =
          finished.obj.x !== finished.origX || finished.obj.y !== finished.origY;
      } else if (finished.kind === 'resize') {
        changed =
          finished.obj.w !== finished.orig.w ||
          finished.obj.h !== finished.orig.h ||
          finished.obj.x !== finished.orig.x ||
          finished.obj.y !== finished.orig.y;
      } else if (finished.kind === 'rotate') {
        changed = finished.obj.angle !== finished.origAngle;
      } else if (finished.kind === 'wallEnd') {
        const pt = finished.wall[finished.end];
        changed = pt.x !== finished.origPt.x || pt.y !== finished.origPt.y;
      }
    }

    if (changed) {
      api.commit();
    }

    const screenPt = eventScreenPoint(e);
    updateIdleCursor(screenPt, screenToWorld(s, screenPt.x, screenPt.y));
  }

  function onPointerUp(e) {
    finishPointerAction(e, false);
  }

  function onPointerCancel(e) {
    finishPointerAction(e, true);
  }

  function onPointerLeave() {
    if (action) return;
    s.cursor = null;
    api.draw();
  }

  function onWheel(e) {
    e.preventDefault();
    const screenPt = eventScreenPoint(e);
    const oldK = s.view.k || 1;
    const wx = (screenPt.x - s.view.x) / oldK;
    const wy = (screenPt.y - s.view.y) / oldK;

    let dy = e.deltaY || 0;
    if (e.deltaMode === 1) dy *= 16;
    else if (e.deltaMode === 2) dy *= 400;
    if (dy > 300) dy = 300;
    else if (dy < -300) dy = -300;

    const sensitivity = e.ctrlKey ? 0.01 : 0.0015;
    const factor = Math.exp(-dy * sensitivity);
    const newK = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, oldK * factor));

    s.view.k = newK;
    s.view.x = screenPt.x - wx * newK;
    s.view.y = screenPt.y - wy * newK;
    s.cursor = { x: wx, y: wy };
    api.draw();
  }

  function onContextMenu(e) {
    e.preventDefault();
  }

  function onKeyDown(e) {
    if (isEditableTarget(e.target)) return;

    if (e.code === 'Space' || e.key === ' ') {
      e.preventDefault();
      if (!spaceDown) {
        spaceDown = true;
        updateIdleCursor(null, null);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      finishOrSelect(true);
    }
  }

  function onKeyUp(e) {
    if (e.code === 'Space' || e.key === ' ') {
      if (spaceDown) {
        spaceDown = false;
        updateIdleCursor(null, null);
      }
    }
  }

  function onBlur() {
    if (spaceDown) {
      spaceDown = false;
      updateIdleCursor(null, null);
    }
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', onContextMenu);

  const win =
    (canvas.ownerDocument && canvas.ownerDocument.defaultView) ||
    (typeof window !== 'undefined' ? window : null);

  if (win) {
    win.addEventListener('keydown', onKeyDown);
    win.addEventListener('keyup', onKeyUp);
    win.addEventListener('blur', onBlur);
  }

  return function unbind() {
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerCancel);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('contextmenu', onContextMenu);
    if (win) {
      win.removeEventListener('keydown', onKeyDown);
      win.removeEventListener('keyup', onKeyUp);
      win.removeEventListener('blur', onBlur);
    }
  };
}

