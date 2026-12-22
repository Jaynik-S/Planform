import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
const state = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('planform.v1')))
async function enter(p, selector, value) {
  await p.fill(selector, value)
  await p.press(selector, 'Enter')
}
async function confirmModal(p) {
  await p.locator('#modal[open]').waitFor()
  await p.click('#modal button[value=confirm]')
  await p.locator('#modal').waitFor({ state: 'hidden' })
}
test.beforeEach(async ({ page: p }) => {
  p.on('pageerror', (e) => {
    throw e
  })
  await p.goto('/')
  await p.waitForSelector('#select')
})
test('connected walls, snap, exact length, units, history, tape', async ({ page: p }) => {
  await p.click('#file')
  await p.click('#new')
  await confirmModal(p)
  await p.click('#wall')
  for (const x of [
    [121, 140],
    [723, 140],
    [723, 540],
    [121, 540],
    [121, 140],
  ])
    await p.mouse.click(...x)
  await p.keyboard.press('Escape')
  const walls = (await state(p)).plan.walls
  expect(walls.length).toBe(4)
  expect(walls[0].b.x - walls[0].a.x).toBe(150.5)
  expect(walls[3].b).toEqual(walls[0].a)
  await p.mouse.click(400, 140)
  await enter(p, '#length', '185.5')
  const plan = (await state(p)).plan
  expect(plan.walls[0].b).toEqual(plan.walls[1].a)
  expect(plan.walls[0].b.x - plan.walls[0].a.x).toBeCloseTo(185.5)
  await p.click('#m')
  await expect(p.locator('#length')).toHaveValue('4.7117')
  await p.click('#in')
  expect((await state(p)).plan).toEqual(plan)
  await p.keyboard.press('Control+z')
  expect((await state(p)).plan.walls).toEqual(walls)
  await p.keyboard.press('Control+Shift+z')
  expect((await state(p)).plan).toEqual(plan)
  await p.evaluate(() => {
    const ctx = document.querySelector('canvas').getContext('2d')
    const fill = ctx.fillText.bind(ctx)
    window.labels = []
    ctx.fillText = (...args) => {
      window.labels.push(args[0])
      fill(...args)
    }
  })
  await p.click('#measure')
  await p.mouse.click(120, 141)
  await p.mouse.click(520, 140)
  expect(await p.evaluate(() => window.labels.some((x) => x.includes('100 in')))).toBeTruthy()
})
test('custom library, file round trip, persistence', async ({ page: p }) => {
  // Leave room for both full-size copies without overlapping sample furniture.
  await p.click('#file')
  await p.click('#new')
  await confirmModal(p)
  await p.click('#rect')
  await p.mouse.click(450, 260)
  await enter(p, '#name', 'New desk')
  await enter(p, '#w', '150.5')
  await enter(p, '#angle', '25')
  await p.click('.colors button:nth-child(2)')
  await p.click('#save')
  await p.click('#list button:first-child')
  await p.mouse.click(450, 650)
  let data = await state(p)
  expect(data.plan.objects).toHaveLength(2)
  expect(
    data.plan.objects
      .slice(-2)
      .every((o) => o.name === 'New desk' && o.angle === 25 && o.w === 150.5 && o.color === '#d78078'),
  ).toBeTruthy()
  await p.click('#m')
  await p.reload()
  await p.waitForSelector('#select')
  expect(await state(p)).toEqual({ ...data, unit: 'm' })
  for (const ext of ['png', 'json']) {
    await p.click('#export')
    const pending = p.waitForEvent('download')
    await p.click('#' + ext)
    const file = await (await pending).path(),
      bytes = await readFile(file)
    if (ext === 'png') {
      expect(bytes.toString('ascii', 1, 4)).toBe('PNG')
      expect(bytes.length).toBeGreaterThan(15000)
    } else {
      expect(JSON.parse(bytes).plan).toEqual(data.plan)
      await p.click('#file')
      await p.click('#new')
      await confirmModal(p)
      await p.setInputFiles('#upload', file)
      await confirmModal(p)
      await expect.poll(async () => (await state(p)).plan).toEqual(data.plan)
    }
  }
})
test('pointer resize, rotate, move, duplicate, delete, zoom and pan', async ({ page: p }) => {
  await p.click('#file')
  await p.click('#new')
  await confirmModal(p)
  await p.click('#circle')
  await p.mouse.click(509, 454)
  async function drag(x, y, a, b) {
    await p.mouse.move(x, y)
    await p.mouse.down()
    await p.mouse.move(a, b, { steps: 6 })
    await p.mouse.up()
  }
  await drag(569, 514, 609, 534)
  let obj = (await state(p)).plan.objects[0]
  expect(obj.w).toBe(40)
  expect(obj.h).toBe(40)
  await drag(529, 368, 635, 474)
  obj = (await state(p)).plan.objects[0]
  expect(obj.angle).toBeCloseTo(90)
  await drag(529, 474, 609, 554)
  expect((await state(p)).plan.objects[0].x).toBe(25)
  await p.keyboard.press('Control+d')
  expect((await state(p)).plan.objects.length).toBe(2)
  await p.keyboard.press('Delete')
  expect((await state(p)).plan.objects.length).toBe(1)
  await p.mouse.wheel(0, -250)
  await expect(p.locator('output')).not.toHaveText('100%')
  await p.keyboard.down('Space')
  await drag(609, 554, 409, 354)
  await p.keyboard.up('Space')
  await p.mouse.click(409, 354)
  await expect(p.locator('#w')).toHaveValue('40')
  await p.click('#fit')
  await p.mouse.click(509, 454)
  await expect(p.locator('#w')).toHaveValue('40')
})
test('tab between exact fields, drag a shared wall endpoint', async ({ page: p }) => {
  await p.fill('#w', '80')
  await p.press('#w', 'Tab')
  await expect(p.locator('#h')).toBeFocused()
  await p.mouse.click(400, 138)
  await p.mouse.move(941, 138)
  await p.mouse.down()
  await p.mouse.move(900, 160, { steps: 4 })
  await p.mouse.up()
  const { walls } = (await state(p)).plan
  expect(walls[0].b).toEqual(walls[1].a)
  expect(walls[0].b.y).toBeGreaterThan(0)
})
test('styled modal: rename confirm, escape cancel, empty input, new plan, invalid import notice', async ({
  page: p,
}) => {
  const originalName = (await state(p)).plan.name
  await p.click('#file')
  await p.click('#rename')
  const input = p.locator('#modal input')
  await expect(p.locator('#modal')).toBeVisible()
  await expect(input).toBeFocused()
  await input.fill('   ')
  await expect(p.locator('#modal button[value=confirm]')).toBeDisabled()
  await input.fill('Studio')
  await input.press('Enter')
  await expect(p.locator('#modal')).not.toBeVisible()
  await expect(p.locator('#title')).toHaveText('Studio')
  expect((await state(p)).plan.name).toBe('Studio')

  await p.click('#file')
  await p.click('#rename')
  await expect(input).toBeFocused()
  await input.fill('Discarded')
  await p.keyboard.press('Escape')
  await expect(p.locator('#modal')).not.toBeVisible()
  await expect(p.locator('#title')).toHaveText('Studio')
  expect((await state(p)).plan.name).toBe('Studio')
  expect(originalName).not.toBe('Studio')

  await p.click('#file')
  await p.click('#new')
  await confirmModal(p)
  await expect.poll(async () => (await state(p)).plan.walls).toEqual([])
  expect((await state(p)).plan.objects).toEqual([])

  await p.setInputFiles('#upload', {
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{not valid json'),
  })
  const notice = p.locator('#notice')
  await expect(notice).toBeVisible()
  await expect(notice).toContainText('Unable to open this file. Choose a valid Planform JSON plan.')
  await expect(notice).toHaveClass(/error/)
})
