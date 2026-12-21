import { fmt } from './units.js';
import { pinned } from './model.js';

const BG = '#17191c';
const WALL_COLOR = '#f3efe4';
const ACCENT = '#efb675';
const ACCENT_GLOW = 'rgba(239, 182, 117, 0.24)';
const DEFAULT_OBJ_COLOR = '#7a9bb8';

const GRID_MINOR = 'rgba(235, 240, 248, 0.042)';
const GRID_MAJOR = 'rgba(235, 240, 248, 0.092)';
const GRID_ORIGIN = 'rgba(235, 240, 248, 0.15)';

const FONT_SANS = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const FONT_MONO = "'Cascadia Mono', 'SF Mono', 'JetBrains Mono', ui-monospace, Consolas, monospace";

const M_TO_IN = 1 / 0.0254;
const MIN_GRID_PX = 20;
const MAX_GRID_LINES = 400;
const ROT_HANDLE_OFFSET = 26;

const IN_LADDER = [
  [0.5, 12],
  [1, 12],
  [2, 6],
  [3, 4],
  [6, 4],
  [12, 4],
  [24, 5],
  [48, 5],
  [60, 4],
  [120, 5],
  [240, 5],
];

function fmtUnit(inches, unit) {
  const u = unit === 'm' ? 'm' : 'in';
  return `${fmt(inches, u)} ${u}`;
}

function fmtDims(w, h, unit, isCircle) {
  const u = unit === 'm' ? 'm' : 'in';
  if (isCircle && Math.abs(w - h) < 1e-3) {
    return `Ø${fmt(w, u)} ${u}`;
  }
  return `${fmt(w, u)} × ${fmt(h, u)} ${u}`;
}

function fmtAngleDeg(dx, dy) {
  let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  deg = ((deg % 360) + 360) % 360;
  const rounded = Math.round(deg * 10) / 10;
  const norm = rounded >= 360 ? 0 : rounded;
  return Math.abs(norm - Math.round(norm)) < 1e-6
    ? `${Math.round(norm)}°`
    : `${norm.toFixed(1)}°`;
}

function parseHexColor(hex) {
  if (typeof hex !== 'string') return { r: 122, g: 155, b: 184 };
  const s = hex.trim().replace(/^#/, '');
  let r, g, b;
  if (s.length === 3 || s.length === 4) {
    r = parseInt(s[0] + s[0], 16);
    g = parseInt(s[1] + s[1], 16);
    b = parseInt(s[2] + s[2], 16);
  } else if (s.length === 6 || s.length === 8) {
    r = parseInt(s.slice(0, 2), 16);
    g = parseInt(s.slice(2, 4), 16);
    b = parseInt(s.slice(4, 6), 16);
  } else {
    return { r: 122, g: 155, b: 184 };
  }
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    return { r: 122, g: 155, b: 184 };
  }
  return { r, g, b };
}

function muteRgb({ r, g, b }, mix = 0.18) {
  const gray = r * 0.299 + g * 0.587 + b * 0.114;
  return {
    r: Math.round(r + (gray - r) * mix),
    g: Math.round(g + (gray - g) * mix),
    b: Math.round(b + (gray - b) * mix),
  };
}

function rgba(rgb, a) {
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${a})`;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.arcTo(x + w, y, x + w, y + rad, rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  ctx.lineTo(x + rad, y + h);
  ctx.arcTo(x, y + h, x, y + h - rad, rad);
  ctx.lineTo(x, y + rad);
  ctx.arcTo(x, y, x + rad, y, rad);
  ctx.closePath();
}

function normalizeReadableAngle(rad) {
  let a = ((rad % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a > Math.PI / 2 - 1e-4) a -= Math.PI;
  else if (a <= -Math.PI / 2 - 1e-4) a += Math.PI;
  return a;
}

function computeGridStep(k, unit) {
  if (unit === 'm') {
    const minMeters = MIN_GRID_PX / (k * M_TO_IN);
    const safeMin = Math.max(minMeters, 1e-5);
    const pow = Math.pow(10, Math.floor(Math.log10(safeMin)));
    const mults = [
      [1, 5],
      [2, 5],
      [5, 4],
      [10, 5],
    ];
    for (let i = 0; i < mults.length; i++) {
      const [m, ratio] = mults[i];
      if (m * pow >= safeMin) {
        return { minor: m * pow * M_TO_IN, majorRatio: ratio };
      }
    }
    return { minor: 10 * pow * M_TO_IN, majorRatio: 5 };
  }

  for (let i = 0; i < IN_LADDER.length; i++) {
    const [step, ratio] = IN_LADDER[i];
    if (step * k >= MIN_GRID_PX) {
      return { minor: step, majorRatio: ratio };
    }
  }

  const minWorld = MIN_GRID_PX / k;
  if (minWorld < IN_LADDER[0][0]) {
    const safeMin = Math.max(minWorld, 1e-5);
    const pow = Math.pow(10, Math.floor(Math.log10(safeMin)));
    for (const m of [1, 2, 5, 10]) {
      if (m * pow >= safeMin) {
        return { minor: m * pow, majorRatio: 5 };
      }
    }
  }

  const minFeet = Math.max(minWorld / 12, 1);
  const pow = Math.pow(10, Math.floor(Math.log10(minFeet)));
  for (const m of [1, 2, 5, 10]) {
    if (m * pow >= minFeet) {
      return { minor: m * pow * 12, majorRatio: 5 };
    }
  }
  return { minor: 10 * pow * 12, majorRatio: 5 };
}

function drawGrid(ctx, W, H, view, unit) {
  const k = view.k;
  let { minor, majorRatio } = computeGridStep(k, unit);
  if (!Number.isFinite(minor) || minor <= 0) return;

  const worldLeft = -view.x / k;
  const worldRight = (W - view.x) / k;
  const worldTop = -view.y / k;
  const worldBottom = (H - view.y) / k;

  let guard = 0;
  while (
    ((worldRight - worldLeft) / minor > MAX_GRID_LINES ||
      (worldBottom - worldTop) / minor > MAX_GRID_LINES) &&
    guard < 32
  ) {
    minor *= 2;
    guard++;
  }

  const iStart = Math.floor(worldLeft / minor);
  const iEnd = Math.ceil(worldRight / minor);
  const jStart = Math.floor(worldTop / minor);
  const jEnd = Math.ceil(worldBottom / minor);

  if (iEnd - iStart > MAX_GRID_LINES + 4 || jEnd - jStart > MAX_GRID_LINES + 4) {
    return;
  }

  ctx.save();
  ctx.lineWidth = 1;

  // Minor lines
  ctx.strokeStyle = GRID_MINOR;
  ctx.beginPath();
  for (let i = iStart; i <= iEnd; i++) {
    if (i % majorRatio === 0) continue;
    const x = Math.round(i * minor * k + view.x) + 0.5;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
  }
  for (let j = jStart; j <= jEnd; j++) {
    if (j % majorRatio === 0) continue;
    const y = Math.round(j * minor * k + view.y) + 0.5;
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
  }
  ctx.stroke();

  // Major lines
  ctx.strokeStyle = GRID_MAJOR;
  ctx.beginPath();
  for (let i = iStart; i <= iEnd; i++) {
    if (i === 0 || i % majorRatio !== 0) continue;
    const x = Math.round(i * minor * k + view.x) + 0.5;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
  }
  for (let j = jStart; j <= jEnd; j++) {
    if (j === 0 || j % majorRatio !== 0) continue;
    const y = Math.round(j * minor * k + view.y) + 0.5;
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
  }
  ctx.stroke();

  // Subtle origin axes
  const hasOriginX = iStart <= 0 && iEnd >= 0;
  const hasOriginY = jStart <= 0 && jEnd >= 0;
  if (hasOriginX || hasOriginY) {
    ctx.strokeStyle = GRID_ORIGIN;
    ctx.beginPath();
    if (hasOriginX) {
      const ox = Math.round(view.x) + 0.5;
      ctx.moveTo(ox, 0);
      ctx.lineTo(ox, H);
    }
    if (hasOriginY) {
      const oy = Math.round(view.y) + 0.5;
      ctx.moveTo(0, oy);
      ctx.lineTo(W, oy);
    }
    ctx.stroke();
  }

  ctx.restore();
}

function fitTextWithEllipsis(ctx, text, maxWidth) {
  if (!text) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ell = '…';
  const ellW = ctx.measureText(ell).width;
  if (maxWidth <= ellW + 4) return '';
  let lo = 1;
  let hi = text.length;
  let best = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const w = ctx.measureText(text.slice(0, mid)).width + ellW;
    if (w <= maxWidth) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best >= 2 ? text.slice(0, best).trimEnd() + ell : '';
}

function drawPillText(ctx, text, x, y, opts = {}) {
  const {
    font = `500 10.5px ${FONT_MONO}`,
    color = WALL_COLOR,
    bg = 'rgba(23, 25, 28, 0.84)',
    border = null,
    padX = 5,
    padY = 2.5,
    radius = 3.5,
    angle = 0,
  } = opts;

  ctx.save();
  ctx.translate(x, y);
  if (angle) ctx.rotate(angle);
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const metrics = ctx.measureText(text);
  const textW = metrics.width;
  const fontSizeMatch = /(\d+(?:\.\d+)?)px/.exec(font);
  const textH = fontSizeMatch ? parseFloat(fontSizeMatch[1]) : 11;

  const boxW = textW + padX * 2;
  const boxH = textH + padY * 2;

  drawRoundedRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, radius);
  if (bg) {
    ctx.fillStyle = bg;
    ctx.fill();
  }
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  ctx.fillStyle = color;
  ctx.fillText(text, 0, 0.5);
  ctx.restore();
}

// Inset line work for the starter library. Its outer bounds stay identical
// to the editable rectangle or circle used for snapping and measurement.
function furniture(ctx, detail, w, h) {
  if (!detail || Math.min(w,h)<20) return;
  ctx.save();
  ctx.lineWidth = 1;
  ctx.globalAlpha = .65;
  ctx.translate(-w/2,-h/2);
  const inset = Math.min(w,h)*.07;
  const box = (x,y,width,height) => {
    drawRoundedRect(ctx,x,y,width,height,inset*.6);
    ctx.stroke();
  };
  if (detail==='sofa' || detail==='chair') {
    const arm = Math.min(w*.15,h*.16);
    const n = detail==='chair'?1:3;
    const seat = (w-arm*2)/n;
    box(2,2,arm-3,h-4);
    box(w-arm+1,2,arm-3,h-4);
    for(let i=0;i<n;i++){
      const x=arm+i*seat+1;
      box(x,2,seat-2,h*.2-2);
      box(x,h*.2+2,seat-2,h*.8-4);
    }
  } else if(detail==='round'){
    ctx.beginPath();
    ctx.arc(w/2,h/2,w*.44,0,2*Math.PI);
    ctx.stroke();
  } else if(detail==='table'){
    box(inset,inset,w-2*inset,h-2*inset);
  } else if(detail==='console'||detail==='shelf'){
    const vertical=detail==='shelf';
    for(const t of [.21,.79]){
      if(vertical) ctx.strokeRect(0,h*t,w,3);
      else ctx.strokeRect(w*t,0,3,h);
    }
  }
  ctx.restore();
}

function drawObjectShape(ctx, obj, view, unit, opts = {}) {
  const { isSelected = false, isGhost = false } = opts;
  const k = view.k;
  const sw = Math.abs(obj.w || 0) * k;
  const sh = Math.abs(obj.h || 0) * k;
  if (sw < 0.5 || sh < 0.5) return { drewLabel: false, sx: 0, sy: 0, sw, sh };

  const sx = obj.x * k + view.x;
  const sy = obj.y * k + view.y;
  const isCircle = obj.type === 'circle';
  const angleRad = ((obj.angle || 0) * Math.PI) / 180;

  const baseRgb = parseHexColor(obj.color || DEFAULT_OBJ_COLOR);
  const mutedFill = muteRgb(baseRgb, 0.16);
  const fillAlpha = isGhost ? 0.12 : isSelected ? 0.24 : 0.17;
  const strokeColor = isSelected
    ? ACCENT
    : rgba(baseRgb, isGhost ? 0.72 : 0.84);

  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(angleRad);

  // Shape path
  ctx.beginPath();
  if (isCircle) {
    ctx.ellipse(0, 0, sw / 2, sh / 2, 0, 0, Math.PI * 2);
  } else {
    ctx.rect(-sw / 2, -sh / 2, sw, sh);
  }

  ctx.fillStyle = rgba(mutedFill, fillAlpha);
  ctx.fill();

  if (isSelected) {
    ctx.save();
    ctx.strokeStyle = ACCENT_GLOW;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();
  }

  if (isGhost) {
    ctx.setLineDash([5, 4]);
  }
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = isSelected ? 1.65 : 1.25;
  ctx.stroke();
  furniture(ctx,obj.detail,sw,sh);
  ctx.restore();

  // Centered name + dimensions (avoid clipping)
  const drewLabel = drawObjectLabels(ctx, obj, sx, sy, sw, sh, angleRad, unit, isGhost);
  return { drewLabel, sx, sy, sw, sh };
}

function drawObjectLabels(ctx, obj, sx, sy, sw, sh, angleRad, unit, isGhost) {
  const isCircle = obj.type === 'circle';
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  const dimStr = fmtDims(Math.abs(obj.w || 0), Math.abs(obj.h || 0), unit, isCircle);

  const scaleFactor = isCircle ? 0.84 : 1;
  let availW = sw * scaleFactor - 10;
  let availH = sh * scaleFactor - 8;

  if (availW < 18 && availH < 18) return false;

  let textAngle = normalizeReadableAngle(angleRad);

  // For tall narrow rectangles, align text along the longer vertical axis
  if (!isCircle && availH > availW * 1.45 && availH >= 38 && availW < 76) {
    textAngle = normalizeReadableAngle(angleRad - Math.PI / 2);
    const tmp = availW;
    availW = availH;
    availH = tmp;
  }

  if (availW < 22 || availH < 12) return false;

  // Choose adaptive font sizes within readable bounds
  let nameSize = Math.min(14, Math.max(10, Math.min(availW / 6, availH / 2.3)));
  let dimSize = Math.min(12, Math.max(9, nameSize - 1.5));

  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(textAngle);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const nameFont = (sz) => `600 ${sz.toFixed(1)}px ${FONT_SANS}`;
  const dimFont = (sz) => `500 ${sz.toFixed(1)}px ${FONT_MONO}`;

  // Check if name fits width; shrink slightly if needed
  let finalName = name;
  if (name) {
    ctx.font = nameFont(nameSize);
    let nw = ctx.measureText(name).width;
    if (nw > availW && nameSize > 9) {
      const ratio = availW / nw;
      nameSize = Math.max(9, nameSize * ratio);
      ctx.font = nameFont(nameSize);
    }
    finalName = fitTextWithEllipsis(ctx, name, availW);
  }

  // Check if dim fits width; shrink slightly if needed
  ctx.font = dimFont(dimSize);
  let dw = ctx.measureText(dimStr).width;
  if (dw > availW && dimSize > 8) {
    const ratio = availW / dw;
    dimSize = Math.max(8, dimSize * ratio);
    ctx.font = dimFont(dimSize);
    dw = ctx.measureText(dimStr).width;
  }
  const canShowDim = dw <= availW + 0.5;

  const lineGap = 2.5;
  const bothHeight = nameSize + dimSize + lineGap;
  const showName = Boolean(finalName) && availH >= nameSize + 1;
  const showBoth = showName && canShowDim && availH >= bothHeight + 1;
  const showDimOnly = !showName && canShowDim && availH >= dimSize + 1;

  if (!showName && !showDimOnly) {
    ctx.restore();
    return false;
  }

  const alpha = isGhost ? 0.72 : 1;
  const haloColor = `rgba(15, 17, 20, ${isGhost ? 0.45 : 0.78})`;

  ctx.lineJoin = 'round';
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = haloColor;

  if (showBoth) {
    const yName = -(dimSize + lineGap) * 0.5;
    const yDim = (nameSize + lineGap) * 0.5;

    ctx.font = nameFont(nameSize);
    ctx.strokeText(finalName, 0, yName);
    ctx.fillStyle = `rgba(243, 239, 228, ${alpha})`;
    ctx.fillText(finalName, 0, yName);

    ctx.font = dimFont(dimSize);
    ctx.strokeText(dimStr, 0, yDim);
    ctx.fillStyle = `rgba(216, 222, 230, ${0.82 * alpha})`;
    ctx.fillText(dimStr, 0, yDim);
  } else if (showName) {
    ctx.font = nameFont(nameSize);
    ctx.strokeText(finalName, 0, 0);
    ctx.fillStyle = `rgba(243, 239, 228, ${alpha})`;
    ctx.fillText(finalName, 0, 0);
  } else {
    ctx.font = dimFont(dimSize);
    ctx.strokeText(dimStr, 0, 0);
    ctx.fillStyle = `rgba(216, 222, 230, ${0.85 * alpha})`;
    ctx.fillText(dimStr, 0, 0);
  }

  ctx.restore();
  return true;
}

function drawSelectedObjectHandles(ctx, obj, view, unit, drewLabel) {
  const k = view.k;
  const sw = Math.abs(obj.w || 0) * k;
  const sh = Math.abs(obj.h || 0) * k;
  const sx = obj.x * k + view.x;
  const sy = obj.y * k + view.y;
  const hw = sw / 2;
  const hh = sh / 2;
  const angleRad = ((obj.angle || 0) * Math.PI) / 180;

  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(angleRad);

  // Subtle bounding box for circular objects so corner handles are visually anchored
  if (obj.type === 'circle') {
    ctx.save();
    ctx.strokeStyle = 'rgba(239, 182, 117, 0.45)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.strokeRect(-hw, -hh, sw, sh);
    ctx.restore();
  }

  // Rotation handle stem (26px above top center)
  const rotY = -hh - ROT_HANDLE_OFFSET;
  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(0, -hh);
  ctx.lineTo(0, rotY);
  ctx.stroke();

  // Rotation handle circle
  ctx.beginPath();
  ctx.arc(0, rotY, 4.75, 0, Math.PI * 2);
  ctx.fillStyle = BG;
  ctx.fill();
  ctx.lineWidth = 1.75;
  ctx.strokeStyle = ACCENT;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, rotY, 1.4, 0, Math.PI * 2);
  ctx.fillStyle = ACCENT;
  ctx.fill();

  // 4 corner handles
  const corners = [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ];
  const hs = 7;
  ctx.fillStyle = BG;
  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = 1.75;
  for (let i = 0; i < corners.length; i++) {
    const [cx, cy] = corners[i];
    ctx.fillRect(cx - hs / 2, cy - hs / 2, hs, hs);
    ctx.strokeRect(cx - hs / 2, cy - hs / 2, hs, hs);
  }

  ctx.restore();

  // If the selected object was too small to show interior labels, show a crisp floating pill
  if (!drewLabel) {
    const isCircle = obj.type === 'circle';
    const dimStr = fmtDims(Math.abs(obj.w || 0), Math.abs(obj.h || 0), unit, isCircle);
    const label = obj.name ? `${obj.name} · ${dimStr}` : dimStr;
    const radius = Math.hypot(hw, hh);
    drawPillText(ctx, label, sx, sy + radius + 14, {
      font: `500 10.5px ${FONT_MONO}`,
      color: ACCENT,
      bg: 'rgba(23, 25, 28, 0.92)',
      border: 'rgba(239, 182, 117, 0.55)',
      padX: 6,
      padY: 3,
    });
  }
}

function drawWallSegment(ctx, wall, view, unit, isSelected) {
  const { a, b } = wall;
  if (!a || !b) return;
  const k = view.k;
  const ax = a.x * k + view.x;
  const ay = a.y * k + view.y;
  const bx = b.x * k + view.x;
  const by = b.y * k + view.y;

  const dx = bx - ax;
  const dy = by - ay;
  const slen = Math.hypot(dx, dy);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (isSelected) {
    ctx.strokeStyle = ACCENT_GLOW;
    ctx.lineWidth = 7.5;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }

  ctx.strokeStyle = isSelected ? ACCENT : wall.locked ? '#a4b9c4' : WALL_COLOR;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.stroke();
  ctx.restore();

  // Parallel length label offset outside clockwise rooms
  const worldLen = Math.hypot(b.x - a.x, b.y - a.y);
  if (worldLen < 1e-4 || slen < 1) return;
  if (!isSelected && slen < 24) return;

  const ux = dx / slen;
  const uy = dy / slen;
  // Left-hand normal in screen coords (+x right, +y down) points outside clockwise rooms
  const nx = uy;
  const ny = -ux;

  const offset = 14;
  const lx = (ax + bx) * 0.5 + nx * offset;
  const ly = (ay + by) * 0.5 + ny * offset;
  const textAngle = normalizeReadableAngle(Math.atan2(dy, dx));
  const label = fmtUnit(worldLen, unit);
  const fontSize = slen < 44 && !isSelected ? 10 : 12;

  drawPillText(ctx, label, lx, ly, {
    font: `500 ${fontSize}px ${FONT_MONO}`,
    color: isSelected ? ACCENT : 'rgba(243, 239, 228, 0.88)',
    bg: 'rgba(23, 25, 28, 0.82)',
    border: isSelected ? 'rgba(239, 182, 117, 0.45)' : null,
    padX: 4.5,
    padY: 2,
    radius: 3,
    angle: textAngle,
  });
}

function drawWallNodes(ctx, walls, view, W, H, selectedWall) {
  const k = view.k;
  const seen = new Set();
  const margin = 16;

  ctx.save();
  ctx.fillStyle = BG;
  ctx.strokeStyle = WALL_COLOR;
  ctx.lineWidth = 1.5;

  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    if (!w || !w.a || !w.b) continue;
    const pts = [w.a, w.b];
    for (let p = 0; p < 2; p++) {
      const pt = pts[p];
      const key = `${Math.round(pt.x * 100)},${Math.round(pt.y * 100)}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const sx = pt.x * k + view.x;
      const sy = pt.y * k + view.y;
      if (sx < -margin || sx > W + margin || sy < -margin || sy > H + margin) continue;

      ctx.beginPath();
      ctx.arc(sx, sy, 2.75, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();

  // Selected wall endpoint handles
  if (selectedWall && !selectedWall.locked && selectedWall.a && selectedWall.b) {
    ctx.save();
    const pts = [selectedWall.a, selectedWall.b];
    for (let p = 0; p < 2; p++) {
      if (pinned(walls, pts[p])) continue;
      const sx = pts[p].x * k + view.x;
      const sy = pts[p].y * k + view.y;

      ctx.beginPath();
      ctx.arc(sx, sy, 6, 0, Math.PI * 2);
      ctx.fillStyle = BG;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = ACCENT;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(sx, sy, 2, 0, Math.PI * 2);
      ctx.fillStyle = ACCENT;
      ctx.fill();
    }
    ctx.restore();
  }
}

function resolveGuideOrientation(s) {
  const { guide, start, end, cursor } = s;
  if (guide !== 'x' && guide !== 'y') return null;

  const anchor = start || end || cursor;
  if (!anchor) return null;

  // If drawing a segment start->end, infer exact axis from segment geometry when clear
  if (start && end) {
    const dx = Math.abs(end.x - start.x);
    const dy = Math.abs(end.y - start.y);
    if (dy < 1e-3 && dx >= 1e-3) return { axis: 'h', pt: start };
    if (dx < 1e-3 && dy >= 1e-3) return { axis: 'v', pt: start };
    return { axis: guide === 'x' ? 'h' : 'v', pt: start };
  }

  // 'x' -> horizontal guide (along X axis), 'y' -> vertical guide (along Y axis)
  return { axis: guide === 'x' ? 'h' : 'v', pt: anchor };
}

function drawGuide(ctx, s, view, W, H) {
  const resolved = resolveGuideOrientation(s);
  if (!resolved) return;

  ctx.save();
  ctx.strokeStyle = 'rgba(239, 182, 117, 0.44)';
  ctx.lineWidth = 1;
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  if (resolved.axis === 'h') {
    const y = Math.round(resolved.pt.y * view.k + view.y) + 0.5;
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
  } else {
    const x = Math.round(resolved.pt.x * view.k + view.x) + 0.5;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
  }
  ctx.stroke();
  ctx.restore();
}

function drawLiveSegment(ctx, start, end, view, unit, isMeasure) {
  const k = view.k;
  const ax = start.x * k + view.x;
  const ay = start.y * k + view.y;
  const bx = end.x * k + view.x;
  const by = end.y * k + view.y;

  const dx = bx - ax;
  const dy = by - ay;
  const slen = Math.hypot(dx, dy);
  const wdx = end.x - start.x;
  const wdy = end.y - start.y;
  const worldLen = Math.hypot(wdx, wdy);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (isMeasure) {
    // Measurement tape line
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.setLineDash([]);

    // Perpendicular end ticks
    if (slen > 2) {
      const nx = (dy / slen) * 6;
      const ny = -(dx / slen) * 6;
      ctx.beginPath();
      ctx.moveTo(ax - nx, ay - ny);
      ctx.lineTo(ax + nx, ay + ny);
      ctx.moveTo(bx - nx, by - ny);
      ctx.lineTo(bx + nx, by + ny);
      ctx.stroke();
    }
  } else {
    // Live wall preview
    ctx.strokeStyle = ACCENT_GLOW;
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();

    ctx.strokeStyle = WALL_COLOR;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([8, 5]);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Endpoints
  const pts = [
    [ax, ay],
    [bx, by],
  ];
  for (let i = 0; i < pts.length; i++) {
    ctx.beginPath();
    ctx.arc(pts[i][0], pts[i][1], 3.75, 0, Math.PI * 2);
    ctx.fillStyle = BG;
    ctx.fill();
    ctx.lineWidth = 1.75;
    ctx.strokeStyle = ACCENT;
    ctx.stroke();
  }
  ctx.restore();

  // Live dimension + angle readout
  if (worldLen >= 1e-4 && slen > 1) {
    const ux = dx / slen;
    const uy = dy / slen;
    const nx = uy;
    const ny = -ux;
    const offset = 18;
    const lx = (ax + bx) * 0.5 + nx * offset;
    const ly = (ay + by) * 0.5 + ny * offset;
    const textAngle = normalizeReadableAngle(Math.atan2(dy, dx));
    const text = `${fmtUnit(worldLen, unit)} · ${fmtAngleDeg(wdx, wdy)}`;

    drawPillText(ctx, text, lx, ly, {
      font: `600 11px ${FONT_MONO}`,
      color: ACCENT,
      bg: 'rgba(23, 25, 28, 0.92)',
      border: 'rgba(239, 182, 117, 0.65)',
      padX: 6.5,
      padY: 3,
      radius: 4,
      angle: textAngle,
    });
  }
}

function drawCursorSnap(ctx, cursor, view, snap, tool) {
  if (!cursor) return;
  if (
    tool !== 'wall' &&
    tool !== 'measure' &&
    tool !== 'rect' &&
    tool !== 'circle' &&
    tool !== 'place'
  ) {
    return;
  }
  const sx = cursor.x * view.k + view.x;
  const sy = cursor.y * view.k + view.y;

  ctx.save();
  if (snap) {
    // Crisp snap ring + subtle crosshair ticks
    ctx.strokeStyle = 'rgba(239, 182, 117, 0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sx - 10, sy);
    ctx.lineTo(sx - 6, sy);
    ctx.moveTo(sx + 6, sy);
    ctx.lineTo(sx + 10, sy);
    ctx.moveTo(sx, sy - 10);
    ctx.lineTo(sx, sy - 6);
    ctx.moveTo(sx, sy + 6);
    ctx.lineTo(sx, sy + 10);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(sx, sy, 4.75, 0, Math.PI * 2);
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(sx, sy, 1.6, 0, Math.PI * 2);
    ctx.fillStyle = ACCENT;
    ctx.fill();
  } else {
    ctx.strokeStyle = 'rgba(243, 239, 228, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sx - 6, sy);
    ctx.lineTo(sx + 6, sy);
    ctx.moveTo(sx, sy - 6);
    ctx.lineTo(sx, sy + 6);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(sx, sy, 1.5, 0, Math.PI * 2);
    ctx.fillStyle = WALL_COLOR;
    ctx.fill();
  }
  ctx.restore();
}

export function draw(canvas, s, clean = false) {
  if (!canvas || !s) return;

  let W, H, dpr;
  if (clean) {
    dpr = 1;
    W = canvas.width;
    H = canvas.height;
  } else {
    const rawDpr = (typeof window !== 'undefined' && Number(window.devicePixelRatio)) || 1;
    const rect =
      !canvas.clientWidth && typeof canvas.getBoundingClientRect === 'function'
        ? canvas.getBoundingClientRect()
        : null;
    const cssW = canvas.clientWidth || (rect && rect.width) || 0;
    const cssH = canvas.clientHeight || (rect && rect.height) || 0;
    if (cssW > 0 && cssH > 0) {
      dpr = rawDpr;
      W = cssW;
      H = cssH;
      const pxW = Math.max(1, Math.round(cssW * dpr));
      const pxH = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== pxW) canvas.width = pxW;
      if (canvas.height !== pxH) canvas.height = pxH;
    } else {
      dpr = 1;
      W = canvas.width;
      H = canvas.height;
    }
  }

  if (W <= 0 || H <= 0) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const rawView = s.view || { x: 0, y: 0, k: 1 };
  const view = {
    x: Number.isFinite(rawView.x) ? rawView.x : 0,
    y: Number.isFinite(rawView.y) ? rawView.y : 0,
    k: Number.isFinite(rawView.k) && rawView.k > 0 ? rawView.k : 1,
  };
  const unit = s.unit === 'm' ? 'm' : 'in';
  const plan = s.plan || {};
  const walls = Array.isArray(plan.walls) ? plan.walls : [];
  const objects = Array.isArray(plan.objects) ? plan.objects : [];
  const selectedId = clean ? null : s.selected;
  const selection = new Set(clean ? [] : s.selection);

  // 1. Background
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, W, H);

  // 2. Adaptive grid
  if (!clean) {
    drawGrid(ctx, W, H, view, unit);
  }

  // 3. Axis guide
  if (!clean && s.guide) {
    drawGuide(ctx, s, view, W, H);
  }

  // 4. Objects (unselected first, then selected on top)
  let selectedObj = null;
  let selectedObjDrewLabel = true;
  const cullMargin = 80;

  for (let i = 0; i < objects.length; i++) {
    const obj = objects[i];
    if (!obj) continue;
    if (selectedId != null && obj.id === selectedId) {
      selectedObj = obj;
      continue;
    }
    const sx = obj.x * view.k + view.x;
    const sy = obj.y * view.k + view.y;
    const r = Math.hypot(obj.w || 0, obj.h || 0) * 0.5 * view.k;
    if (sx + r < -cullMargin || sx - r > W + cullMargin || sy + r < -cullMargin || sy - r > H + cullMargin) {
      continue;
    }
    const shape = drawObjectShape(ctx, obj, view, unit, {isSelected:selection.has(obj.id)});
    if (clean && !shape.drewLabel) {
      const dims = fmtDims(obj.w, obj.h, unit, obj.type === 'circle');
      drawPillText(ctx, [obj.name,dims].filter(Boolean).join(' · '), sx, sy+14);
    }
  }

  if (selectedObj) {
    const res = drawObjectShape(ctx, selectedObj, view, unit, { isSelected: true, isGhost: false });
    selectedObjDrewLabel = res.drewLabel;
  }

  // 5. Walls (unselected first, then selected on top)
  let selectedWall = null;
  for (let i = 0; i < walls.length; i++) {
    const wall = walls[i];
    if (!wall || !wall.a || !wall.b) continue;
    if (selectedId != null && wall.id === selectedId) {
      selectedWall = wall;
      continue;
    }
    const ax = wall.a.x * view.k + view.x;
    const ay = wall.a.y * view.k + view.y;
    const bx = wall.b.x * view.k + view.x;
    const by = wall.b.y * view.k + view.y;
    if (
      Math.max(ax, bx) < -cullMargin ||
      Math.min(ax, bx) > W + cullMargin ||
      Math.max(ay, by) < -cullMargin ||
      Math.min(ay, by) > H + cullMargin
    ) {
      continue;
    }
    drawWallSegment(ctx, wall, view, unit, selection.has(wall.id));
  }

  if (selectedWall) {
    drawWallSegment(ctx, selectedWall, view, unit, true);
  }

  // Wall circular endpoint nodes + selected wall endpoint handles
  drawWallNodes(ctx, walls, view, W, H, selectedWall);

  // 6-8. Interactive overlays (omitted on clean PNG export)
  if (!clean) {
    if (s.box) {
      const {x,y,w,h} = s.box;
      ctx.save();
      ctx.fillStyle = 'rgba(239,182,117,.09)';
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 1;
      ctx.fillRect(x,y,w,h);
      ctx.strokeRect(x,y,w,h);
      ctx.restore();
    }
    // Template or shape click-to-place ghost preview
    if (s.cursor && !s.start) {
      if (s.template) {
        drawObjectShape(ctx, {...s.template, x:s.cursor.x, y:s.cursor.y}, view, unit, {isGhost:true});
      }
    }

    // Live start -> end interactions
    if (s.start && s.end) {
      if (s.tool === 'wall') {
        drawLiveSegment(ctx, s.start, s.end, view, unit, false);
      } else if (s.tool === 'measure') {
        drawLiveSegment(ctx, s.start, s.end, view, unit, true);

      }
    }

    // Selected object corner handles + rotation handle 26px above top center
    if (selectedObj) {
      drawSelectedObjectHandles(ctx, selectedObj, view, unit, selectedObjDrewLabel);
    }

    // Cursor snap point
    if (s.cursor) {
      drawCursorSnap(ctx, s.cursor, view, Boolean(s.snap), s.tool);
    }
  }
}
