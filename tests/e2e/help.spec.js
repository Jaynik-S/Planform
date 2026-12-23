import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page: p }) => {
  p.on('pageerror', (e) => {
    throw e
  })
  await p.goto('/')
  await p.waitForSelector('#help')
})

test('shortcuts and tips popover toggles via button, ?, Escape, and outside click', async ({ page: p }) => {
  const btn = p.locator('#help')
  const panel = p.locator('#helpPanel')

  await expect(panel).toBeHidden()
  await expect(btn).toHaveAttribute('aria-expanded', 'false')

  await btn.click()
  await expect(panel).toBeVisible()
  await expect(btn).toHaveAttribute('aria-expanded', 'true')
  await expect(panel).toContainText('Ctrl')
  await expect(panel).toContainText('Tools & view')

  await p.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(btn).toHaveAttribute('aria-expanded', 'false')
  await expect(btn).toBeFocused()

  await p.keyboard.press('?')
  await expect(panel).toBeVisible()
  await expect(btn).toHaveAttribute('aria-expanded', 'true')

  await p.locator('canvas').click({ position: { x: 200, y: 200 } })
  await expect(panel).toBeHidden()
  await expect(btn).toHaveAttribute('aria-expanded', 'false')
})
