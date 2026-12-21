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
} from 'lucide'
import { draw as render } from './render.js'
import { bind } from './interaction.js'
import { example, blank, id, fit, validate, editWall, palette } from './model.js'
import { fmt, factor } from './units.js'

const $ = (q) => document.querySelector(q)
const canvas = $('canvas')
const icons = () =>
  createIcons({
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
  ...(data || example()),
  tool: 'select',
  template: null,
  cursor: null,
  start: null,
  end: null,
  guide: null,
  selected: data ? null : undefined,
}
if (!data) s.selected = s.plan.objects[0].id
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
function tool(name) {
  s.tool = name
  s.start = s.end = s.guide = s.selected = null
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
  refresh()
}
for (const [name] of tools) $('#' + name).onclick = () => tool(name)
function draw() {
  render(canvas, s)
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
    const { plan, library, unit, snap } = s
    localStorage.setItem(key, JSON.stringify({ plan, library, unit, snap }))
    $('#status').innerHTML = icon('check') + ' Saved locally'
  } catch {
    $('#status').textContent = 'Save failed · Export JSON'
  }
}
const history = [structuredClone(s.plan)]
let index = 0
function commit(keepFields = false) {
  try {
    validate(s.plan)
  } catch {
    s.plan = structuredClone(history[index])
    refresh()
    return
  }
  history.splice(++index, Infinity, structuredClone(s.plan))
  if (index >= 100) {
    history.shift()
    index--
  }
  refresh(keepFields)
}
function restore(delta) {
  if (!history[index + delta]) return
  index += delta
  s.plan = structuredClone(history[index])
  tool('select')
}
function place({ x, y }) {
  const o = { ...s.template, id: id(), x, y }
  s.plan.objects.push(o)
  s.tool = 'select'
  s.template = null
  s.selected = o.id
  commit()
}
function duplicate() {
  const o = structuredClone(selected())
  if (!o) return
  o.id = id()
  if (o.a) {
    for (const p of [o.a, o.b]) {
      p.x += 8
      p.y += 8
    }
    s.plan.walls.push(o)
  } else {
    o.x += 8
    o.y += 8
    s.plan.objects.push(o)
  }
  s.selected = o.id
  commit()
}
function remove() {
  if (!selected()) return
  for (const k of ['walls', 'objects']) s.plan[k] = s.plan[k].filter((o) => o.id !== s.selected)
  s.selected = null
  commit()
}
function inspector() {
  const o = selected(),
    root = $('#props')
  if (!o) {
    root.innerHTML = `<h2>${icon('drafting-compass')}Plan details</h2><div class="row">${s.plan.walls.length} walls · ${s.plan.objects.length} objects</div><p>Select a wall or object to edit its dimensions.</p><p>Scroll to zoom · Space + drag to pan</p><button class="action" id="startWall">${icon('pen-line')}Draw walls</button>`
    $('#startWall').onclick = () => tool('wall')
    return
  }
  const wall = !!o.a,
    circle = o.type === 'circle'
  const length = wall && Math.hypot(o.b.x - o.a.x, o.b.y - o.a.y)
  const angle = wall ? (Math.atan2(o.b.y - o.a.y, o.b.x - o.a.x) * 180) / Math.PI : o.angle
  const field = (key, label, value, suffix = s.unit) =>
    `<label>${label}<span class="field"><input type="number" step="any" id="${key}" value="${value}">${suffix}</span></label>`
  root.innerHTML = `<h2>${icon(wall ? 'pen-line' : circle ? 'circle' : 'rectangle-horizontal')}${wall ? 'Wall' : circle ? 'Circle' : 'Rectangle'}<button title="Deselect" id="deselect">${icon('x')}</button></h2>
    ${
      wall
        ? field('length', 'Length', fmt(length, s.unit))
        : `<label>Name<span class="field"><input id="name" maxlength="80"></span></label>
    <div class="row">${field('w', circle ? 'Diameter' : 'Width', fmt(o.w, s.unit))}${circle ? '' : field('h', 'Height', fmt(o.h, s.unit))}</div>`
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
  if (!wall) {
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
      refresh()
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
      else if (!v || !Number.isFinite(n) || (k !== 'angle' && n <= 0)) return refresh()
      else if (wall)
        editWall(s.plan.walls, o, k === 'length' ? n / factor(s.unit) : length, k === 'angle' ? n : angle)
      else if (k === 'angle') o.angle = n % 360
      else {
        o[k] = n / factor(s.unit)
        if (circle) o.h = o.w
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
    row.innerHTML = `<button><svg class="thumb" viewBox="0 0 44 40"><rect x="2" y="${circle ? 3 : 20 - Math.min(16, (20 * o.h) / o.w)}" width="${circle ? 34 : 40}" height="${circle ? 34 : Math.min(32, (40 * o.h) / o.w)}" rx="${circle ? 17 : 3}" stroke="${o.color}" fill="${o.color}" fill-opacity=".22"/></svg><span></span></button><button class="remove" title="Remove saved object">${icon('x')}</button>`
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
      refresh()
    }
    $('#list').append(row)
  }
}
function refresh(keepFields = false) {
  $('#title').textContent = s.plan.name
  $('#undo').disabled = !index
  $('#redo').disabled = index === history.length - 1
  for (const [name] of tools) $('#' + name).classList.toggle('active', s.tool === name)
  canvas.style.cursor = s.tool === 'select' ? 'default' : s.tool === 'pan' ? 'grab' : 'crosshair'
  for (const unit of ['in', 'm']) $('#' + unit).classList.toggle('active', s.unit === unit)
  $('#snap').classList.toggle('active', s.snap)
  $('#snap span').textContent = s.snap ? (s.unit === 'm' ? '0.01 m' : '0.5 in') : 'Off'
  if (!keepFields) inspector()
  library()
  save()
  icons()
  draw()
}

$('#undo').onclick = () => restore(-1)
$('#redo').onclick = () => restore(1)
$('#snap').onclick = () => {
  s.snap = !s.snap
  refresh()
}
for (const unit of ['in', 'm'])
  $('#' + unit).onclick = () => {
    s.unit = unit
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
  const k = Math.min(200, Math.max(1e-10, v.k * m))
  v.x = x + ((v.x - x) * k) / v.k
  v.y = y + ((v.y - y) * k) / v.k
  v.k = k
  draw()
}
$('#plus').onclick = () => zoom(1.25)
$('#minus').onclick = () => zoom(0.8)
document.addEventListener('click', (e) => {
  for (const name of ['file', 'export']) {
    const menu = $('#' + name + 's')
    menu.hidden = !$('#' + name).contains(e.target) || !menu.hidden
  }
})
function replace(plan) {
  s.plan = plan
  s.selected = s.template = s.start = s.end = s.guide = null
  s.tool = 'select'
  s.view = fitted()
  commit()
}
$('#new').onclick = () => {
  if (confirm('Clear this plan and start a new one? Saved objects will remain.')) replace(blank())
}
$('#rename').onclick = () => {
  const name = prompt('Plan name', s.plan.name)?.trim()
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
    if (confirm('Replace the current plan with the imported plan?')) {
      s.unit = next.unit === 'm' ? 'm' : 'in'
      replace(next.plan)
    }
  } catch {
    alert('Unable to open this file. Choose a valid Planform JSON plan.')
  }
}
function download(blob, ext) {
  if (!blob) return alert('Export failed')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = s.plan.name + '.' + ext
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
$('#json').onclick = () =>
  download(
    new Blob([JSON.stringify({ version: 1, plan: s.plan, unit: s.unit }, null, 2)], {
      type: 'application/json',
    }),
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
  if (e.target instanceof HTMLInputElement) return
  const k = e.key.toLowerCase()
  if (e.ctrlKey || e.metaKey) {
    if (!['z', 'd', 'y'].includes(k)) return
    e.preventDefault()
    if (k === 'd') duplicate()
    else restore(k === 'y' || e.shiftKey ? 1 : -1)
  } else if (k === 'delete' || k === 'backspace') {
    e.preventDefault()
    remove()
  } else if (k === 'f') $('#fit').click()
  else if (k === 's') $('#snap').click()
  else if (k === 'escape') document.querySelectorAll('.menu').forEach((menu) => (menu.hidden = true))
  else for (const [name, , shortcut] of tools) if (k === shortcut.toLowerCase()) tool(name)
})
bind(canvas, s, { draw, refresh, commit, tool, id, place })
new ResizeObserver(draw).observe(canvas)
refresh()
