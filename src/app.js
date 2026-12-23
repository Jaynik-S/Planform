import {
  createIcons,
  ChevronDown,
  FilePlus2,
  Pencil,
  FolderOpen,
  Undo2,
  Redo2,
  Download,
  Image,
  FileJson,
  PanelRight,
  Minus,
  Plus,
  Scan,
  Magnet,
  Bookmark,
  MousePointer2,
  Hand,
  RectangleHorizontal,
  Circle,
  Ruler,
  X,
  Copy,
  Trash2,
  Check,
  BookmarkPlus,
  DraftingCompass,
  PenLine,
  Lock,
  LockOpen,
  RotateCw,
  MoveHorizontal,
  Keyboard,
} from 'lucide'
import { draw as render } from './render.js'
import { bind } from './interaction.js'
import { example, blank, id, fit, validate, editWall, palette, pinned, MIN_ZOOM, MAX_ZOOM } from './model.js'
import { move, valid, constrain } from './collision.js'
import { createGuides } from './clearance.js'
import { fmt, factor } from './units.js'

const $ = (q) => document.querySelector(q)
const canvas = $('canvas')
const icons = (root = document) =>
  createIcons({
    root,
    icons: {
      ChevronDown,
      FilePlus2,
      Pencil,
      FolderOpen,
      Undo2,
      Redo2,
      Download,
      Image,
      FileJson,
      PanelRight,
      Minus,
      Plus,
      Scan,
      Magnet,
      Bookmark,
      MousePointer2,
      Hand,
      RectangleHorizontal,
      Circle,
      Ruler,
      X,
      Copy,
      Trash2,
      Check,
      BookmarkPlus,
      DraftingCompass,
      PenLine,
      Lock,
      LockOpen,
      RotateCw,
      MoveHorizontal,
      Keyboard,
    },
  })
const icon = (name) => `<b data-lucide="${name}"></b>`
const key = 'planform.v1'
let data
try {
  data = JSON.parse(localStorage.getItem(key))
  if (data) validate(data.plan)
} catch {
  data = null
}
document.body.classList.toggle('closed', innerWidth <= 850)
const s = {
  unit: 'in',
  snap: true,
  autoRotate: false,
  alwaysGuides: false,
  library: [],
  ...(data || example()),
  tool: 'select',
  template: null,
  cursor: null,
  start: null,
  end: null,
  guide: null,
  selected: data ? null : undefined,
}
if (data)
  s.library = Array.isArray(data.library)
    ? data.library.filter(
        (o) =>
          o &&
          typeof o === 'object' &&
          (o.type === 'rect' || (o.type === 'circle' && o.w === o.h)) &&
          Number.isFinite(o.w) &&
          o.w > 0 &&
          Number.isFinite(o.h) &&
          o.h > 0 &&
          Number.isFinite(o.angle) &&
          typeof o.name === 'string' &&
          typeof o.color === 'string' &&
          /^#[a-f0-9]{6}$/i.test(o.color),
      )
    : []
if (!data) s.selected = s.plan.objects[0].id
s.selection = s.selected ? [s.selected] : []
const guides = createGuides(canvas, s, commit)
let noticeTimer
function notify(message, kind = 'info') {
  clearTimeout(noticeTimer)
  const el = $('#notice')
  el.textContent = message
  el.classList.toggle('error', kind === 'error')
  el.hidden = false
  noticeTimer = setTimeout(() => (el.hidden = true), 2000)
}
function ask({ title, message = '', input, confirmLabel = 'Confirm' }) {
  const dialog = $('#modal')
  const hasInput = input !== undefined
  if (dialog.open) return Promise.resolve(hasInput ? null : false)
  const prev = document.activeElement
  const form = dialog.querySelector('form')
  const msg = $('#modal-message')
  const fieldWrap = $('#modal-field')
  const field = $('#modal-input')
  const cancelBtn = $('#modal-cancel')
  const confirmBtn = $('#modal-confirm')
  $('#modal-title').textContent = title
  msg.textContent = message
  msg.hidden = !message
  confirmBtn.textContent = confirmLabel
  fieldWrap.hidden = !hasInput
  if (hasInput) {
    field.value = String(input)
    const sync = () => (confirmBtn.disabled = !field.value.trim())
    field.oninput = sync
    sync()
  } else {
    field.oninput = null
    confirmBtn.disabled = false
  }
  return new Promise((resolve) => {
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      form.onsubmit = cancelBtn.onclick = dialog.oncancel = dialog.onclick = dialog.onclose = null
      field.oninput = null
      if (prev && typeof prev.focus === 'function') prev.focus()
      resolve(value)
    }
    let confirmed = null
    form.onsubmit = (e) => {
      if (hasInput && !field.value.trim()) return e.preventDefault()
      confirmed = hasInput ? field.value.trim() : true
    }
    cancelBtn.onclick = () => dialog.close('cancel')
    dialog.onclick = (e) => {
      if (e.target === dialog) dialog.close('cancel')
    }
    dialog.onclose = () => finish(confirmed !== null ? confirmed : hasInput ? null : false)
    dialog.showModal()
    if (hasInput) {
      field.focus()
      field.select()
    } else confirmBtn.focus()
  })
}
const fitted = () => fit(s.plan, canvas.clientWidth, canvas.clientHeight)
s.view = fitted()
const selected = () =>
  s.plan.objects.find((o) => o.id === s.selected) || s.plan.walls.find((w) => w.id === s.selected)
const tools = [
  ['select', 'Select', 'V', 'mouse-pointer-2'],
  ['pan', 'Pan', 'H', 'hand'],
  ['wall', 'Draw walls', 'W', 'pen-line'],
  ['rect', 'Rectangle', 'R', 'rectangle-horizontal'],
  ['circle', 'Circle', 'C', 'circle'],
  ['measure', 'Tape measure', 'T', 'ruler'],
]
$('nav').innerHTML = tools
  .map(
    ([name, label, shortcut, symbol], i) =>
      `${i === 2 || i === 5 ? '<i></i>' : ''}<button id="${name}" title="${label} (${shortcut})" aria-label="${label}">${icon(symbol)}</button>`,
  )
  .join('')
function tool(name, selection = []) {
  s.tool = name
  s.start = s.end = s.guide = null
  s.selection = selection
  s.selected = selection.length === 1 ? selection[0] : null
  if (name !== 'place') s.template = null
  if (name === 'rect' || name === 'circle') {
    const circle = name === 'circle'
    s.template = {
      type: name,
      name: circle ? 'Circle' : 'Rectangle',
      w: circle ? 30 : 48,
      h: 30,
      angle: 0,
      color: palette[3],
    }
  }
  sync()
}
for (const [name] of tools) $('#' + name).onclick = () => tool(name)
function draw() {
  render(canvas, s)
  guides()
  $('output').textContent = Number((s.view.k * 25).toPrecision(3)) + '%'
  const hint = {
    wall: s.start ? 'Click next corner · Esc to finish' : 'Click to start a wall',
    measure: 'Click two points to measure',
    place: 'Click to place object',
    rect: 'Click to place rectangle',
    circle: 'Click to place circle',
  }[s.tool]
  $('#tip').hidden = !hint
  $('#tip').textContent = hint || ''
}
function save() {
  try {
    const { plan, library, unit, snap, autoRotate, alwaysGuides } = s
    localStorage.setItem(key, JSON.stringify({ plan, library, unit, snap, autoRotate, alwaysGuides }))
    $('#status').innerHTML = icon('check') + ' Saved locally'
    icons($('#status'))
  } catch {
    $('#status').textContent = 'Save failed · Export JSON'
  }
}
const history = [structuredClone(s.plan)]
let index = 0
let nudgeState = { time: 0, key: '' }
let nudgeBlockedAt = 0
function commit(keepFields = false, coalesce = false) {
  try {
    validate(s.plan)
  } catch {
    s.plan = structuredClone(history[index])
    nudgeState.time = 0
    refresh()
    return
  }
  if (coalesce && index > 0) {
    history.splice(index, Infinity, structuredClone(s.plan))
  } else {
    history.splice(++index, Infinity, structuredClone(s.plan))
    if (index >= 100) {
      history.shift()
      index--
    }
    nudgeState.time = 0
  }
  refresh(keepFields)
}
function restore(delta) {
  if (!history[index + delta]) return
  index += delta
  nudgeState.time = 0
  s.plan = structuredClone(history[index])
  tool('select')
  save()
}
function nudge(keyName, shift) {
  const ids = new Set(s.selection)
  const objects = s.plan.objects.filter((o) => ids.has(o.id))
  if (!objects.length) return
  const step = (s.unit === 'm' ? 0.01 / factor('m') : 0.5) * (shift ? 10 : 1)
  const dx = keyName === 'arrowleft' ? -step : keyName === 'arrowright' ? step : 0
  const dy = keyName === 'arrowup' ? -step : keyName === 'arrowdown' ? step : 0
  let moved = false
  for (const o of objects) {
    const desired = { ...o, x: o.x + dx, y: o.y + dy }
    const result = move(o, desired, s.plan, { slide: false, snap: 0 })
    if (Math.hypot(result.x - o.x, result.y - o.y) > 1e-6) {
      Object.assign(o, result)
      moved = true
    }
  }
  const now = Date.now()
  if (!moved) {
    if (now - nudgeBlockedAt > 1000) {
      nudgeBlockedAt = now
      notify('Nudge blocked by a wall or object')
    }
    return
  }
  const selKey = [...ids].sort().join(',')
  const coalesce = now - nudgeState.time < 600 && nudgeState.key === selKey && index > 0
  commit(false, coalesce)
  nudgeState = { time: now, key: selKey }
}
function place({ x, y }) {
  const o = { ...s.template, id: id(), x, y }
  if (!valid(o, s.plan)) return notify('Choose a free space')
  s.plan.objects.push(o)
  s.tool = 'select'
  s.template = null
  s.selected = o.id
  s.selection = [o.id]
  commit()
}
function duplicate() {
  const o = structuredClone(selected())
  if (!o) return
  o.id = id()
  if (o.a) {
    o.locked = false
    for (const p of [o.a, o.b]) {
      p.x += 8
      p.y += 8
    }
    s.plan.walls.push(o)
  } else {
    const angle = (o.angle * Math.PI) / 180
    const dx = o.type === 'circle' ? o.w : Math.abs(o.w * Math.cos(angle)) + Math.abs(o.h * Math.sin(angle))
    const dy = o.type === 'circle' ? o.h : Math.abs(o.h * Math.cos(angle)) + Math.abs(o.w * Math.sin(angle))
    const free = [
      [dx, 0],
      [-dx, 0],
      [0, dy],
      [0, -dy],
    ].find(([x, y]) => valid({ ...o, x: o.x + x, y: o.y + y }, s.plan))
    if (!free) {
      s.template = o
      tool('place')
      return
    }
    o.x += free[0]
    o.y += free[1]
    s.plan.objects.push(o)
  }
  s.selected = o.id
  s.selection = [o.id]
  commit()
}
function remove() {
  const ids = new Set(s.selection)
  for (const w of s.plan.walls) if (w.locked) ids.delete(w.id)
  if (!ids.size) return
  for (const k of ['walls', 'objects']) s.plan[k] = s.plan[k].filter((o) => !ids.has(o.id))
  s.selected = null
  s.selection = []
  commit()
}
function selectedWalls() {
  const ids = new Set(s.selection)
  return s.plan.walls.filter((w) => ids.has(w.id))
}
function setLocked(locked) {
  const walls = selectedWalls()
  if (!walls.length) return
  for (const w of walls) w.locked = locked
  commit()
}
function lockControls(root, walls) {
  const row = document.createElement('div')
  row.className = 'row locks'
  for (const lock of [true, false]) {
    if (!walls.some((w) => !!w.locked !== lock)) continue
    const button = document.createElement('button')
    button.id = lock ? 'lock' : 'unlock'
    button.className = 'action'
    button.title = 'Toggle wall lock (L)'
    button.innerHTML =
      icon(lock ? 'lock' : 'lock-open') +
      (lock ? 'Lock' : 'Unlock') +
      (walls.length === 1 ? ' wall' : ' walls')
    button.onclick = () => setLocked(lock)
    row.append(button)
  }
  root.querySelector('h2').after(row)
}
function inspector() {
  const o = selected(),
    root = $('#props')
  if (s.selection.length > 1) {
    const walls = selectedWalls()
    root.innerHTML = `<h2>${s.selection.length} selected<button id="deselect" title="Deselect" aria-label="Deselect">${icon('x')}</button></h2>
      <p>${walls.length} walls · ${s.selection.length - walls.length} objects · ${walls.filter((w) => w.locked).length} locked</p>
      <button id="delete" class="action">${icon('trash-2')}Delete unlocked items</button>`
    if (walls.length) lockControls(root, walls)
    $('#delete').disabled = walls.filter((w) => w.locked).length === s.selection.length
    $('#delete').onclick = remove
    $('#deselect').onclick = () => tool('select')
    return
  }
  if (!o) {
    root.innerHTML = `<h2>${icon('drafting-compass')}Plan details</h2><div class="row">${s.plan.walls.length} walls · ${s.plan.objects.length} objects</div><p>Select a wall or object to edit its dimensions.</p><p>Scroll to zoom · Space + drag to pan</p><button class="action" id="startWall">${icon('pen-line')}Draw walls</button>`
    $('#startWall').onclick = () => tool('wall')
    return
  }
  const wall = !!o.a,
    circle = o.type === 'circle'
  const wallMetrics = () => ({
    length: Math.hypot(o.b.x - o.a.x, o.b.y - o.a.y),
    angle: (Math.atan2(o.b.y - o.a.y, o.b.x - o.a.x) * 180) / Math.PI,
  })
  const { length, angle } = wall ? wallMetrics() : { length: false, angle: o.angle }
  const field = (key, label, value, suffix = s.unit) =>
    `<label>${label}<span class="field"><input type="number" step="any" id="${key}" value="${value}">${suffix}</span></label>`
  root.innerHTML = `<h2>${icon(wall ? 'pen-line' : circle ? 'circle' : 'rectangle-horizontal')}${wall ? 'Wall' : circle ? 'Circle' : 'Rectangle'}<button title="Deselect" id="deselect" aria-label="Deselect">${icon('x')}</button></h2>
    ${
      wall
        ? field('length', 'Length', fmt(length, s.unit))
        : `<label>Name<span class="field"><input id="name" maxlength="80"></span></label>
    <div class="row">${field('w', circle ? 'Diameter' : 'Width', fmt(o.w, s.unit))}${circle ? '' : field('h', 'Height', fmt(o.h, s.unit))}</div>
    <div class="row">${field('x', 'Center X', fmt(o.x, s.unit))}${field('y', 'Center Y', fmt(o.y, s.unit))}</div>`
    }
    ${field('angle', wall ? 'Angle' : 'Rotation', +angle.toFixed(3), '°')}
    ${
      wall
        ? ''
        : `<span class="label">Color</span><div class="colors">${palette.map((c) => `<button title="${c}" style="background:${c}" class="${o.color === c ? 'active' : ''}"></button>`).join('')}<input type="color" title="Custom color" value="${o.color}"></div>
    <button class="action" id="save">${icon('bookmark-plus')}Save object</button>`
    }
    <div class="row"><button class="action" id="duplicate">${icon('copy')}Duplicate</button><button class="action" id="delete">${icon('trash-2')}Delete</button></div>`
  $('#deselect').onclick = () => tool('select')
  $('#delete').onclick = remove
  $('#duplicate').onclick = duplicate
  if (wall) {
    lockControls(root, [o])
    $('#delete').disabled = !!o.locked
    if (o.locked || (pinned(s.plan.walls, o.a) && pinned(s.plan.walls, o.b))) {
      for (const input of root.querySelectorAll('input')) input.disabled = true
      if (!o.locked) root.insertAdjacentHTML('beforeend', '<p>Both corners are attached to locked walls.</p>')
    }
  } else {
    $('#name').value = o.name
    root.querySelectorAll('.colors button').forEach(
      (b) =>
        (b.onclick = () => {
          o.color = b.title
          commit()
        }),
    )
    $('#save').onclick = () => {
      s.library.unshift({ ...o, id: id() })
      library()
      refresh(true)
    }
  }
  for (const input of root.querySelectorAll('input')) {
    input.onkeydown = (e) => {
      if (e.key === 'Enter') input.blur()
    }
    input.onchange = () => {
      const k = input.id,
        v = input.value,
        n = Number(v)
      if (input.type === 'color') o.color = v
      else if (k === 'name') o.name = v.trim()
      else if (!v || !Number.isFinite(n) || (['length', 'w', 'h'].includes(k) && n <= 0)) return sync()
      else if (wall) {
        const cur = wallMetrics()
        editWall(s.plan.walls, o, k === 'length' ? n / factor(s.unit) : cur.length, k === 'angle' ? n : cur.angle)
      }
      else {
        const desired = { ...o, [k]: k === 'angle' ? n % 360 : n / factor(s.unit) }
        if (circle) desired.h = desired.w
        const result =
          k === 'x' || k === 'y'
            ? move(o, desired, s.plan, { slide: false, snap: 0 })
            : constrain(o, desired, s.plan)
        if (Math.abs(result[k] - desired[k]) > 1e-6) {
          notify('Edit blocked by a wall or object')
          input.value = k === 'angle' ? +o.angle.toFixed(3) : fmt(o[k], s.unit)
          return
        }
        Object.assign(o, result)
      }
      if (k === 'angle' && !wall) input.value = o.angle
      commit(input.type !== 'color')
    }
  }
}
function library() {
  $('#count').textContent = s.library.length
  $('#list').replaceChildren()
  if (!s.library.length) $('#list').textContent = 'Save an object to reuse it here.'
  for (const o of s.library) {
    const row = document.createElement('div')
    row.className = 'item'
    const circle = o.type === 'circle'
    const dimensions =
      (circle ? 'Ø ' + fmt(o.w, s.unit) : fmt(o.w, s.unit) + ' × ' + fmt(o.h, s.unit)) + ' ' + s.unit
    const scale = Math.min(40 / o.w, 32 / o.h)
    const tw = circle ? 34 : o.w * scale
    const th = circle ? 34 : o.h * scale
    const tx = 22 - tw / 2
    const ty = 20 - th / 2
    const rx = circle ? 17 : Math.min(3, tw / 2, th / 2)
    row.innerHTML = `<button><svg class="thumb" viewBox="0 0 44 40"><rect x="${tx}" y="${ty}" width="${tw}" height="${th}" rx="${rx}" stroke="${o.color}" fill="${o.color}" fill-opacity=".22"/></svg><span></span></button><button class="remove" title="Remove saved object" aria-label="Remove saved object">${icon('x')}</button>`
    const label = row.querySelector('span')
    label.textContent = o.name || o.type
    label.append(Object.assign(document.createElement('small'), { textContent: dimensions }))
    row.firstChild.onclick = () => {
      s.template = o
      tool('place')
      if (innerWidth <= 850) document.body.classList.add('closed')
    }
    row.lastChild.onclick = () => {
      s.library = s.library.filter((x) => x !== o)
      library()
      refresh(true)
    }
    $('#list').append(row)
  }
  icons($('#list'))
}
// Selection/tool/UI state only: no localStorage write, no library rebuild.
function sync(keepFields = false) {
  $('#title').textContent = s.plan.name
  $('#undo').disabled = !index
  $('#redo').disabled = index === history.length - 1
  for (const [name] of tools) $('#' + name).classList.toggle('active', s.tool === name)
  canvas.style.cursor = s.tool === 'select' ? 'default' : s.tool === 'pan' ? 'grab' : 'crosshair'
  for (const unit of ['in', 'm']) $('#' + unit).classList.toggle('active', s.unit === unit)
  $('#snap').classList.toggle('active', s.snap)
  for (const name of ['autoRotate', 'alwaysGuides']) {
    $('#' + name).classList.toggle('active', s[name])
    $('#' + name).setAttribute('aria-pressed', String(s[name]))
  }
  $('#alwaysGuides span').textContent = s.alwaysGuides ? 'Gaps · Always' : 'Gaps · Active'
  $('#alwaysGuides').title =
    'Clearances under ' + fmt(5, s.unit) + ' ' + s.unit + ' · ' + (s.alwaysGuides ? 'Always' : 'Active only')
  $('#snap span').textContent = s.snap ? (s.unit === 'm' ? '0.01 m' : '0.5 in') : 'Off'
  if (!keepFields) {
    inspector()
    icons($('#props'))
  }
  draw()
}
// Plan or prefs changed: sync, then persist.
function refresh(keepFields = false) {
  sync(keepFields)
  save()
}

$('#undo').onclick = () => restore(-1)
$('#redo').onclick = () => restore(1)
for (const name of ['autoRotate', 'alwaysGuides'])
  $('#' + name).onclick = () => {
    s[name] = !s[name]
    refresh()
  }
$('#snap').onclick = () => {
  s.snap = !s.snap
  refresh()
}
for (const unit of ['in', 'm'])
  $('#' + unit).onclick = () => {
    s.unit = unit
    library()
    refresh()
  }
$('#panel').onclick = () => document.body.classList.toggle('closed')
$('#fit').onclick = () => {
  s.view = fitted()
  draw()
}
function zoom(m) {
  const v = s.view,
    x = canvas.clientWidth / 2,
    y = canvas.clientHeight / 2
  const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.k * m))
  v.x = x + ((v.x - x) * k) / v.k
  v.y = y + ((v.y - y) * k) / v.k
  v.k = k
  draw()
}
$('#plus').onclick = () => zoom(1.25)
$('#minus').onclick = () => zoom(0.8)
const helpBtn = $('#help')
const helpPanel = $('#helpPanel')
function setHelpOpen(open, restoreFocus = false) {
  helpPanel.hidden = !open
  helpBtn.setAttribute('aria-expanded', String(open))
  if (!open && restoreFocus) helpBtn.focus()
}
helpBtn.onclick = () => setHelpOpen(helpPanel.hidden)
document.addEventListener('click', (e) => {
  for (const name of ['file', 'export']) {
    const menu = $('#' + name + 's')
    const btn = $('#' + name)
    menu.hidden = !btn.contains(e.target) || !menu.hidden
    btn.setAttribute('aria-expanded', String(!menu.hidden))
  }
  if (!helpBtn.contains(e.target) && !helpPanel.contains(e.target)) setHelpOpen(false)
})
function replace(plan) {
  s.plan = plan
  s.selection = []
  s.selected = s.template = s.start = s.end = s.guide = null
  s.tool = 'select'
  s.view = fitted()
  commit()
}
$('#new').onclick = async () => {
  if (
    await ask({
      title: 'New plan',
      message: 'Clear this plan and start a new one? Saved objects will remain.',
      confirmLabel: 'New plan',
    })
  )
    replace(blank())
}
$('#rename').onclick = async () => {
  const name = await ask({ title: 'Rename plan', input: s.plan.name, confirmLabel: 'Rename' })
  if (name) {
    s.plan.name = name
    commit()
  }
}
$('#import').onclick = () => $('#upload').click()
$('#upload').onchange = async (e) => {
  const file = e.target.files[0]
  if (!file) return
  e.target.value = ''
  try {
    const next = JSON.parse(await file.text())
    validate(next.plan)
    if (
      await ask({
        title: 'Import plan',
        message: 'Replace the current plan with the imported plan?',
        confirmLabel: 'Import',
      })
    ) {
      s.unit = next.unit === 'm' ? 'm' : 'in'
      for (const pref of ['autoRotate', 'alwaysGuides'])
        if (typeof next[pref] === 'boolean') s[pref] = next[pref]
      library()
      replace(next.plan)
    }
  } catch {
    notify('Unable to open this file. Choose a valid Planform JSON plan.', 'error')
  }
}
function download(blob, ext) {
  if (!blob) return notify('Export failed', 'error')
  const name =
    s.plan.name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '') || 'plan'
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name + '.' + ext
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
$('#json').onclick = () =>
  download(
    new Blob(
      [
        JSON.stringify(
          { version: 1, plan: s.plan, unit: s.unit, autoRotate: s.autoRotate, alwaysGuides: s.alwaysGuides },
          null,
          2,
        ),
      ],
      {
        type: 'application/json',
      },
    ),
    'json',
  )
$('#png').onclick = () => {
  const image = document.createElement('canvas')
  image.width = 1600
  image.height = 1200
  render(image, { ...s, view: fit(s.plan, image.width, image.height) }, true)
  image.toBlob((blob) => download(blob, 'png'))
}
window.addEventListener('keydown', (e) => {
  if ($('#modal').open || e.target instanceof HTMLInputElement) return
  const k = e.key.toLowerCase()
  if (canvas.matches(':active') && k !== 'escape') {
    if (e.ctrlKey || e.metaKey) e.preventDefault()
    return
  }
  if (e.ctrlKey || e.metaKey) {
    if (!['z', 'd', 'y', 'a'].includes(k)) return
    e.preventDefault()
    if (k === 'a')
      tool(
        'select',
        [...s.plan.walls, ...s.plan.objects].map((item) => item.id),
      )
    else if (k === 'd') duplicate()
    else restore(k === 'y' || e.shiftKey ? 1 : -1)
    return
  }
  if (e.altKey && k !== 'escape') return
  if (k === 'delete' || k === 'backspace') {
    e.preventDefault()
    remove()
  } else if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
    if (
      e.target instanceof HTMLTextAreaElement ||
      e.target instanceof HTMLSelectElement ||
      e.target?.isContentEditable ||
      document.querySelector('dialog[open]')
    )
      return
    e.preventDefault()
    nudge(k, e.shiftKey)
  } else if (k === 'f') $('#fit').click()
  else if (k === 's') $('#snap').click()
  else if (k === 'l' && !e.repeat) setLocked(selectedWalls().some((w) => !w.locked))
  else if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) setHelpOpen(helpPanel.hidden)
  else if (k === 'escape') {
    const open = [...document.querySelectorAll('.menu')].filter((menu) => !menu.hidden)
    if (open.length) {
      e.preventDefault()
      e.stopImmediatePropagation()
      open.forEach((menu) => (menu.hidden = true))
      for (const name of ['file', 'export']) {
        const btn = $('#' + name)
        if (btn?.hasAttribute('aria-expanded')) btn.setAttribute('aria-expanded', 'false')
      }
    } else if (!helpPanel.hidden) {
      e.preventDefault()
      e.stopImmediatePropagation()
      setHelpOpen(false, true)
    }
  } else for (const [name, , shortcut] of tools) if (k === shortcut.toLowerCase()) tool(name)
})
bind(canvas, s, { draw, sync, commit, tool, id, place })
new ResizeObserver(draw).observe(canvas)
library()
refresh()
icons()
