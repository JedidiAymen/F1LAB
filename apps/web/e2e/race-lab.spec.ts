import { expect, test, type Page } from '@playwright/test'

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)

test('a pit wall game can be played to the final score', async ({ page }) => {
  await page.goto('/pitwall/monza-2025')
  await expect(page.getByText('Decision 1 of')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText('The real team')).toHaveCount(0)
  for (;;) {
    await page.getByRole('button', { name: 'Stay out' }).click()
    await expect(page.getByText('The real team')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole('button', { name: 'Stay out' })).toBeDisabled()
    const next = page.getByRole('button', { name: 'Next decision' })
    if (!await next.isVisible()) break
    await next.click()
  }
  await page.getByRole('button', { name: 'See the final score' }).click()
  await expect(page.getByRole('heading', { name: /pit wall/ }).last()).toBeVisible()
  await page.getByRole('button', { name: 'Play again' }).click()
  await expect(page.getByText('Decision 1 of')).toBeVisible()
})

test('a ghost duel plays, seeks from the chart and ends on the official gap', async ({ page }) => {
  await page.goto('/ghost/monza-2025?a=4-53&b=1-52')
  await expect(page.getByTestId('ghost-gap')).toContainText('Level', { timeout: 20_000 })
  await page.getByRole('button', { name: '2D', exact: true }).click()
  await expect(page.locator('.map-car')).toHaveCount(2)
  await page.getByLabel('Lap time so far').fill('81')
  await expect(page.getByTestId('ghost-gap')).toContainText('NOR ahead by 0.10 s')
  await page.getByRole('button', { name: 'Back to the line' }).click()
  await page.getByRole('button', { name: 'Play duel' }).click()
  await expect(page.getByTestId('ghost-gap')).not.toContainText('0.0 km')
  await page.getByLabel('Lap 2 driver').selectOption('81')
  await expect(page).toHaveURL(/b=81-/)
  await expect(page.getByRole('heading', { name: 'Corner by corner' })).toBeVisible()
})

test('strategies are searched and one can be raced', async ({ page }) => {
  await page.goto('/simulator/monza-2025')
  await page.getByRole('button', { name: 'Find best strategy' }).click({ timeout: 20_000 })
  await expect(page.getByText('(the real plan)')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Use plan 1' }).click()
  await expect(page.getByRole('region', { name: 'Effect of your changes' })).toBeVisible({ timeout: 20_000 })
})

test('win odds stop at the current lap when spoilers are hidden', async ({ page }) => {
  await page.goto('/race-control?session=brazil-2024&view=trace')
  const odds = page.getByRole('region', { name: 'Win probability' })
  await expect(odds.getByRole('button', { name: /Lap 43/ })).toContainText('VERSTAPPEN', { timeout: 20_000 })
  await page.evaluate(() => localStorage.setItem('f1lab-hide-spoilers', 'true'))
  await page.reload()
  await expect(odds).toContainText('The first estimate appears after lap', { timeout: 20_000 })
  await expect(odds).not.toContainText('VERSTAPPEN')
})

test('new pages fit a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const [path, ready] of [['/pitwall/monaco-2023', 'What is your call'], ['/ghost/monaco-2023', 'Corner by corner'], ['/forecast', 'Track record']]) {
    await page.goto(path)
    await expect(page.getByText(ready)).toBeVisible({ timeout: 20_000 })
    expect(await fits(page), path).toBeLessThanOrEqual(0)
  }
})
