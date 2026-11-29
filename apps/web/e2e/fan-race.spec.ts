import { expect, test, type Page } from '@playwright/test'

test.use({ video: 'on' })

async function openMonzaBattle(page: Page) {
  await page.goto('/')
  await page.getByRole('link', { name: 'Explore Monza 2025' }).click()
  await expect(page.getByRole('heading', { name: /One stop. Three contenders./ })).toBeVisible()
  const moment = page.locator('article').filter({ hasText: 'Norris loses time in the pits' })
  await moment.getByRole('link', { name: 'Replay this moment' }).click()
  await expect(page.getByTestId('state-clock')).toHaveAttribute('data-seconds', '4055.629')
}

test('Monza story, battle and cinematic circuit share one replay position', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/race/monza-2025')
  await expect(page.getByRole('img', { name: 'Monza circuit outline' })).toBeVisible()
  await page.screenshot({ path: info.outputPath('monza-story-desktop.png'), fullPage: true })
  await openMonzaBattle(page)
  const battle = page.getByRole('region', { name: 'Driver battle' })
  await expect(battle.getByRole('heading', { name: 'NOR vs PIA' })).toBeVisible()
  await expect(battle.getByTestId('battle-reading')).toContainText(/ahead by|Level on timing/)
  await page.screenshot({ path: info.outputPath('monza-battle-desktop.png') })
  await battle.getByRole('button', { name: /L46 Norris loses/ }).click()
  await expect(page.getByTestId('state-clock')).toHaveAttribute('data-seconds', '4070.629')
  await page.getByRole('button', { name: 'Open 3D view' }).click()
  await expect(page.getByRole('button', { name: 'Orbit', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.circuit3d-driver-label')).toHaveText('NOR')
  await page.screenshot({ path: info.outputPath('monza-orbit-desktop.png') })
  await page.getByRole('button', { name: 'Top', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Top', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Show 2D map' }).click()
  await expect(page.getByTestId('state-clock')).toHaveAttribute('data-seconds', '4070.629')
  await expect(page.getByRole('region', { name: 'Circuit position map' })).toBeVisible()
})

test('mobile spoiler mode persists and reduced motion keeps the replay navigable', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/race/monza-2025')
  await expect(page.getByRole('img', { name: 'Monza circuit outline' })).toBeVisible()
  await page.screenshot({ path: info.outputPath('monza-story-mobile.png'), fullPage: true })
  await page.getByRole('button', { name: 'Hide spoilers' }).click()
  await expect(page.getByText('Norris loses time in the pits')).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Hide spoilers' })).toHaveAttribute('aria-pressed', 'true')
  await page.goto('/race/monza-2025/watch?moment=openf1%3A9912%3Apit_stop%3A15')
  await expect(page.getByTestId('state-clock')).toHaveAttribute('data-seconds', '214.805')
  await expect(page.getByRole('button', { name: 'Next moment' })).toBeDisabled()
  await expect(page.getByText('Norris loses time in the pits')).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'Compare laps' })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByRole('button', { name: 'Hide spoilers' }).click()
  await page.getByRole('button', { name: /Lap 46 Norris loses/ }).click()
  await expect(page.getByTestId('state-clock')).toHaveAttribute('data-seconds', '4055.629')
  await page.getByRole('region', { name: 'Driver battle' }).scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('monza-battle-mobile.png'), fullPage: true })
  await page.getByRole('button', { name: 'Open 3D view' }).click()
  await expect(page.locator('.circuit3d-driver-label')).toHaveText('NOR')
  await page.getByRole('button', { name: 'Top', exact: true }).click()
  await expect(page.getByTestId('state-clock')).toHaveAttribute('data-seconds', '4055.629')
  await page.screenshot({ path: info.outputPath('monza-overhead-mobile.png') })
})

test('missing WebGL falls back to the same 2D replay moment', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      value(this: HTMLCanvasElement, contextId: string, options?: unknown) {
        if (contextId.startsWith('webgl') || contextId === 'experimental-webgl') return null
        return Reflect.apply(original, this, [contextId, options])
      },
    })
  })
  await page.goto('/race/monza-2025/watch?moment=openf1%3A9912%3Apit_stop%3A15')
  await expect(page.getByTestId('state-clock')).toHaveAttribute('data-seconds', '4055.629')
  await page.getByRole('button', { name: 'Open 3D view' }).click()
  await expect(page.getByText('3D is unavailable on this device.', { exact: false })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Circuit position map' })).toBeVisible()
  await expect(page.getByTestId('state-clock')).toHaveAttribute('data-seconds', '4055.629')
})
