import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const wall = (id, x, y, u, v, locked = false) => ({ id, a: { x, y }, b: { x: u, y: v }, locked })
const rect = (id, x, y, w = 20, h = 20) => ({
  id,
  x,
  y,
  w,
  h,
  name: id,
  type: 'rect',
  angle: 0,
  color: '#7ca8da',
})
const state = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('planform.v1')))
const plan = async (p) => (await state(p)).plan
const first = async (p) => (await plan(p)).objects[0]
// Keep Fit deterministic with two passable boundary segments at opposite edges.
const point = (x, y) => [80 + 4 * x, 138 + 4 * y]
const click = (p, x, y) => p.mouse.click(...point(x, y))
async function drag(p, x, y, u, v, steps = 1) {
  await p.mouse.move(...point(x, y))
  await p.mouse.down()
  await p.mouse.move(...point(u, v), { steps })
  await p.mouse.up()
}
async function confirmModal(p) {
  await p.locator('#modal[open]').waitFor()
  await p.click('#modal button[value=confirm]')
  await p.locator('#modal').waitFor({ state: 'hidden' })
}
async function open(p, walls, objects = []) {
  const data = {
    name: 'Room',
    objects,
    walls: [...walls, wall('top', 0, 0, 214.5, 0), wall('bottom', 0, 158, 214.5, 158)],
  }
  await p.setInputFiles('#upload', {
    name: 'room.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ plan: data })),
  })
  await confirmModal(p)
  await expect.poll(async () => await plan(p)).toEqual(data)
}
async function edit(p, selector, n) {
  await p.fill(selector, String(n))
  await p.press(selector, 'Enter')
}
test.beforeEach(async ({ page: p }) => {
  p.on('pageerror', (e) => {
    throw e
  })
  await p.goto('/')
  await p.waitForSelector('#select')
})
test('lock pins connected endpoints, Shift and box select, bulk lock, save and reload', async ({
  page: p,
}) => {
  await open(p, [wall('a', 30, 40, 100, 40), wall('b', 100, 40, 100, 130)], [rect('box', 150, 100)])
  await click(p, 60, 40)
  await p.click('#lock')
  await expect(p.locator('#length')).toBeDisabled()
  await p.keyboard.press('Delete')
  await click(p, 100, 70)
  await drag(p, 100, 40, 110, 30)
  expect((await plan(p)).walls[0]).toEqual(wall('a', 30, 40, 100, 40, true))
  await click(p, 100, 70)
  await p.keyboard.down('Shift')
  await click(p, 65, 40)
  await p.keyboard.up('Shift')
  await expect(p.locator('#props')).toContainText('2 selected')
  await p.click('#unlock')
  expect((await plan(p)).walls.every((w) => !w.locked)).toBe(true)
  await drag(p, 20, 20, 120, 140, 4)
  await expect(p.locator('#props')).toContainText('2 selected')
  await p.keyboard.press('l')
  expect((await plan(p)).walls.map((w) => w.locked)).toEqual([true, true, false, false])
  await p.keyboard.press('Control+a')
  await p.click('#lock')
  expect((await plan(p)).walls.every((w) => w.locked)).toBe(true)
  await p.keyboard.press('Control+z')
  expect((await plan(p)).walls[2].locked).toBe(false)
  await p.keyboard.press('Control+Shift+z')
  await p.click('#autoRotate')
  await p.click('#alwaysGuides')
  await p.click('#export')
  const pending = p.waitForEvent('download')
  await p.click('#json')
  const bytes = await readFile(await (await pending).path())
  await p.keyboard.press('Control+a')
  await p.click('#unlock')
  await p.click('#autoRotate')
  await p.click('#alwaysGuides')
  await p.setInputFiles('#upload', { name: 'locked.json', mimeType: 'application/json', buffer: bytes })
  await confirmModal(p)
  await expect.poll(async () => (await plan(p)).walls.every((w) => w.locked)).toBe(true)
  await p.reload()
  await expect(p.locator('#autoRotate')).toHaveAttribute('aria-pressed', 'true')
  await expect(p.locator('#alwaysGuides')).toHaveAttribute('aria-pressed', 'true')
  expect((await plan(p)).walls.every((w) => w.locked)).toBe(true)
})
test('unlocked passage, high-speed blocking and sliding, exact coordinate, resize and rotation', async ({
  page: p,
}) => {
  await open(p, [wall('divider', 100, 10, 100, 140)], [rect('desk', 50, 60, 20, 40)])
  await drag(p, 50, 60, 150, 60)
  expect((await first(p)).x).toBe(150)
  await click(p, 100, 30)
  await p.click('#lock')
  await drag(p, 150, 60, 50, 90)
  expect((await first(p)).x).toBeCloseTo(110)
  expect((await first(p)).y).toBeCloseTo(90)
  await edit(p, '#x', 30)
  await edit(p, '#w', 50)
  await edit(p, '#angle', 90)
  expect(await first(p)).toMatchObject({ x: 110, w: 20, angle: 0 })
  await drag(p, 100, 110, 60, 110)
  expect((await first(p)).w).toBeCloseTo(20)
  await drag(p, 110, 63.5, 140, 90)
  expect((await first(p)).angle).toBeCloseTo(0)
})
test('object flush capture, sliding and blocked exact edits', async ({ page: p }) => {
  await open(p, [], [rect('desk', 50, 60), rect('bed', 100, 80, 20, 100)])
  await drag(p, 50, 60, 79, 60)
  expect((await first(p)).x).toBeCloseTo(80)
  await drag(p, 80, 60, 130, 90)
  expect((await first(p)).x).toBeCloseTo(80)
  expect((await first(p)).y).toBeCloseTo(90)
  await edit(p, '#w', 60)
  expect((await first(p)).w).toBeCloseTo(20)
})
test('strict clearance threshold, metric input, zero, history, larger gaps and clamping', async ({
  page: p,
}) => {
  await open(
    p,
    [wall('left', 30, 10, 30, 140, true), wall('right', 56, 10, 56, 140, true)],
    [rect('desk', 41, 70), rect('other', 120, 70), rect('box', 142.5, 70)],
  )
  const labels = p.locator('.clearance-label')
  await expect(labels).toHaveCount(0)
  await p.click('#alwaysGuides')
  await expect(labels).toHaveCount(2)
  await p.click('#m')
  await expect(labels).toHaveCount(2)
  await p.click('#alwaysGuides')
  await click(p, 41, 70)
  await expect(labels).toHaveCount(1)
  await expect(labels).toContainText('0.0254')
  await labels.click()
  await edit(p, '.clearance-input', 0)
  expect((await first(p)).x).toBeCloseTo(40)
  await p.keyboard.press('Control+z')
  expect((await first(p)).x).toBeCloseTo(41)
  await p.keyboard.press('Control+Shift+z')
  await p.click('#in')
  await click(p, 40, 70)
  await labels.click()
  await edit(p, '.clearance-input', 8)
  expect((await first(p)).x).toBeCloseTo(46)
  await click(p, 120, 70)
  await labels.click()
  await edit(p, '.clearance-input', 8)
  expect((await first(p)).x).toBeCloseTo(46)
  expect((await plan(p)).objects[1].x).toBeCloseTo(114.5)
  await expect(labels).toHaveCount(0)
})
test('auto-rotate aligns with a locked sloped wall only when enabled', async ({ page: p }) => {
  await open(p, [wall('slope', 20, 30, 180, 110, true)], [rect('desk', 100, 120, 30, 16)])
  await drag(p, 100, 120, 100, 78, 10)
  expect((await first(p)).angle).toBe(0)
  await p.keyboard.press('Control+z')
  await p.click('#autoRotate')
  await drag(p, 100, 120, 100, 78, 12)
  const o = await first(p)
  expect(Math.sin(((o.angle - (Math.atan(0.5) * 180) / Math.PI) * Math.PI) / 90)).toBeCloseTo(0, 5)
  expect(Math.abs(o.y - 0.5 * o.x - 20) / Math.hypot(1, 0.5)).toBeCloseTo(8, 4)
})
test('recover from locking through a circle, then block re-entry and unlocked guides', async ({
  page: p,
}) => {
  const ball = { ...rect('ball', 104, 65), type: 'circle' }
  await open(p, [wall('divider', 100, 30, 100, 110)], [ball])
  await p.keyboard.down('Alt')
  await click(p, 100, 65)
  await p.keyboard.up('Alt')
  await p.click('#lock')
  await drag(p, 104, 65, 150, 65, 6)
  expect((await first(p)).x).toBeCloseTo(150)
  await drag(p, 150, 65, 40, 65)
  expect((await first(p)).x).toBeCloseTo(110)
  await expect(p.locator('.clearance-label')).toHaveCount(1)
  await click(p, 100, 35)
  await p.click('#unlock')
  await click(p, 110, 65)
  await expect(p.locator('.clearance-label')).toHaveCount(0)
  await drag(p, 110, 65, 40, 65)
  expect((await first(p)).x).toBeCloseTo(40)
})
test('Always mode moves the selected side and preserves a nonzero metric edit', async ({ page: p }) => {
  await open(p, [], [rect('a', 50, 70), rect('b', 72.5, 70)])
  await p.click('#alwaysGuides')
  await p.click('#m')
  await click(p, 72.5, 70)
  await p.click('.clearance-label')
  await edit(p, '.clearance-input', 0.0254)
  const { objects } = await plan(p)
  expect(objects[0].x).toBeCloseTo(50)
  expect(objects[1].x).toBeCloseTo(71)
  await p.reload()
  await expect(p.locator('.clearance-label')).toHaveText('0.0254 m')
})
