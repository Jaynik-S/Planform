import { test, expect } from '@playwright/test'

const state = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('planform.v1')))
const zoomPct = async (p) => parseFloat(await p.locator('output').textContent())

async function dispatchTouch(p, type, pointerId, clientX, clientY, isPrimary = false) {
  await p.evaluate(
    ({ type, pointerId, clientX, clientY, isPrimary }) => {
      const canvas = document.querySelector('canvas')
      canvas.dispatchEvent(
        new PointerEvent(type, {
          pointerId,
          pointerType: 'touch',
          clientX,
          clientY,
          isPrimary,
          button: 0,
          buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
          bubbles: true,
          cancelable: true,
        }),
      )
    },
    { type, pointerId, clientX, clientY, isPrimary },
  )
}

test.beforeEach(async ({ page: p }) => {
  p.on('pageerror', (e) => {
    throw e
  })
  await p.goto('/')
  await p.waitForSelector('#select')
})

test('two-finger pinch zooms in, cancels prior touch drag, and leaves mouse working', async ({ page: p }) => {
  await p.click('#file')
  await p.click('#new')
  await p.locator('#modal[open]').waitFor()
  await p.click('#modal button[value=confirm]')
  await p.locator('#modal').waitFor({ state: 'hidden' })
  await expect.poll(async () => (await state(p)).plan.objects).toEqual([])
  await p.click('#circle')
  await p.mouse.click(509, 454)
  await p.click('#fit')

  const beforeObj = (await state(p)).plan.objects[0]
  const beforeZoom = await zoomPct(p)

  // First finger touches the object and begins a drag
  await dispatchTouch(p, 'pointerdown', 1, 509, 454, true)
  await dispatchTouch(p, 'pointermove', 1, 549, 454, true)

  // Second finger lands to start a pinch; prior object drag must revert
  await dispatchTouch(p, 'pointerdown', 2, 709, 454, false)

  // Spread fingers apart to double the distance (zoom ~2x) and shift midpoint right
  await dispatchTouch(p, 'pointermove', 1, 469, 454, true)
  await dispatchTouch(p, 'pointermove', 2, 869, 454, false)

  const afterZoom = await zoomPct(p)
  expect(afterZoom).toBeGreaterThan(beforeZoom * 1.5)

  // Lifting one finger ends the pinch; moving the remaining finger must not drag or zoom
  await dispatchTouch(p, 'pointerup', 2, 869, 454, false)
  const zoomAfterLift = await zoomPct(p)
  await dispatchTouch(p, 'pointermove', 1, 400, 400, true)
  expect(await zoomPct(p)).toBe(zoomAfterLift)

  // Lift the remaining finger to clear touch state
  await dispatchTouch(p, 'pointerup', 1, 400, 400, true)

  // Object position should be unchanged (drag was cancelled without committing)
  const afterObj = (await state(p)).plan.objects[0]
  expect(afterObj.x).toBe(beforeObj.x)
  expect(afterObj.y).toBe(beforeObj.y)

  // Fit back and verify normal mouse click & drag still work
  await p.click('#fit')
  await p.mouse.click(509, 454)
  await expect(p.locator('#w')).toHaveValue(String(beforeObj.w))

  await p.mouse.move(509, 454)
  await p.mouse.down()
  await p.mouse.move(589, 534, { steps: 6 })
  await p.mouse.up()
  const movedObj = (await state(p)).plan.objects[0]
  expect(movedObj.x).not.toBe(beforeObj.x)
})
