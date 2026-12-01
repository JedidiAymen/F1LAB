import { expect, test } from '@playwright/test'

test('replay, map controls, favorite and Radio Center use the same session', async ({ page }) => {
  await page.goto('/race-control')
  await page.getByRole('button', { name: 'Jump to race start' }).click()
  const clock = page.getByTestId('state-clock')
  await expect(clock).toHaveAttribute('data-seconds', '214.805')

  const map = page.getByRole('region', { name: 'Circuit position map' })
  await map.getByRole('button', { name: 'Zoom in map' }).click()
  await expect(map.locator('[data-zoomed]')).toHaveAttribute('data-zoomed', 'true')
  await map.getByRole('button', { name: 'Reset map view' }).click()
  await expect(map.locator('[data-zoomed]')).toHaveAttribute('data-zoomed', 'false')
  await map.getByRole('button', { name: 'Show driver trail' }).click()
  await expect(map.getByRole('button', { name: 'Show driver trail' })).toHaveAttribute('aria-pressed', 'false')

  await page.getByRole('combobox', { name: 'Timing gap metric' }).selectOption('interval')
  await page.getByRole('button', { name: 'Set as favorite' }).click()
  await expect(page.getByRole('button', { name: 'Favorite driver' })).toHaveAttribute('aria-pressed', 'true')
  const selected = await page.locator('.timing-row[aria-pressed="true"]').getAttribute('aria-label')
  await page.getByRole('button', { name: 'Radio Center', exact: true }).click()
  await expect(clock).toHaveAttribute('data-seconds', '214.805')
  await expect(map).toBeHidden()
  await page.getByRole('button', { name: 'Race Control', exact: true }).click()
  await expect(page.locator('.timing-row[aria-pressed="true"]')).toHaveAttribute('aria-label', selected!)
  await page.locator('h1').click()
  await page.keyboard.press('l')
  await expect(clock).toHaveAttribute('data-seconds', '224.805')

  await page.getByRole('link', { name: 'F1LAB race library' }).click()
  await page.getByRole('link', { name: 'Resume Monza' }).click()
  await expect(clock).toHaveAttribute('data-seconds', '224.805')
})

test('APEX navigation and replay fit the supported viewports with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const [width, height] of [[360, 800], [390, 844], [768, 1024], [1280, 800], [1440, 900], [1920, 1080]]) {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    await expect(page.getByRole('link', { name: 'Explore Monza 2025' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `library at ${width}px`).toBeLessThanOrEqual(width)
    await page.goto('/race-control')
    await expect(page.getByRole('region', { name: 'Circuit position map' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `replay at ${width}px`).toBeLessThanOrEqual(width)
    await page.getByRole('button', { name: 'Radio Center', exact: true }).click()
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `radio at ${width}px`).toBeLessThanOrEqual(width)
  }
})

test('desk links restore the selected session and view across reload and browser history', async ({ page }) => {
  await page.goto('/race-control?session=monaco-2023&view=telemetry')
  const session = page.locator('main[data-replay-session="monaco-2023"]')
  const comparison = page.getByRole('tab', { name: 'Compare laps' })
  await expect(session).toBeVisible()
  await expect(comparison).toHaveAttribute('aria-selected', 'true')
  await page.reload()
  await expect(comparison).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('button', { name: 'Strategy', exact: true }).click()
  await expect(page).toHaveURL(/analysis=strategy/)
  await expect(page.getByRole('navigation', { name: 'Strategy views' })).toBeVisible()
  await page.goBack()
  await expect(session).toBeVisible()
  await expect(comparison).toHaveAttribute('aria-selected', 'true')
})
