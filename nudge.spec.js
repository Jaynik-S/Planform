import { test, expect } from '@playwright/test'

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
const first = async (p) => (await state(p)).plan.objects[0]
const point = (x, y) => [80 + 4 * x, 138 + 4 * y]
const click = (p, x, y) => p.mouse.click(...point(x, y))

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
  await p.locator('#modal[open]').waitFor()
  await p.click('#modal button[value=confirm]')
  await expect.poll(async () => (await state(p)).plan).toEqual(data)
}

test.beforeEach(async ({ page: p }) => {
  p.on('pageerror', (e) => {
    throw e
  })
  await p.goto('/')
  await p.waitForSelector('#select')
})

test('arrow keys nudge selected object by 0.5 in and Shift by 5 in', async ({ page: p }) => {
  await open(p, [], [rect('desk', 50, 60)])
  await click(p, 50, 60)
  await p.keyboard.press('ArrowRight')
  expect((await first(p)).x).toBeCloseTo(50.5)
  await expect(p.locator('#x')).toHaveValue('50.5')
  await p.keyboard.press('Shift+ArrowRight')
  expect((await first(p)).x).toBeCloseTo(55.5)
  await expect(p.locator('#x')).toHaveValue('55.5')
  await p.keyboard.press('ArrowUp')
  expect((await first(p)).y).toBeCloseTo(59.5)
  await expect(p.locator('#y')).toHaveValue('59.5')
})

test('repeated nudges toward a locked wall stop at the wall', async ({ page: p }) => {
  await open(p, [wall('divider', 100, 10, 100, 140, true)], [rect('desk', 83, 60, 20, 20)])
  await click(p, 83, 60)
  for (let i = 0; i < 6; i++) await p.keyboard.press('Shift+ArrowRight')
  expect((await first(p)).x).toBeCloseTo(90)
  await expect(p.locator('#x')).toHaveValue('90')
  await expect(p.locator('#notice')).toHaveText('Nudge blocked by a wall or object')
})

test('Ctrl+Z after a burst of nudges restores original position in one step', async ({ page: p }) => {
  await open(p, [], [rect('desk', 50, 60)])
  await click(p, 50, 60)
  await p.keyboard.press('ArrowRight')
  await p.keyboard.press('ArrowRight')
  await p.keyboard.press('Shift+ArrowRight')
  expect((await first(p)).x).toBeCloseTo(56)
  await p.keyboard.press('Control+z')
  expect((await first(p)).x).toBeCloseTo(50)
})
