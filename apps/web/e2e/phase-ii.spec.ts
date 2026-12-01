import { expect, test } from '@playwright/test'

test('season filter is keyboard accessible, shareable, and leads to a real race', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Archive', exact: true }).click()
  const season = page.getByRole('combobox', { name: 'Season', exact: true })
  await expect(season.locator('option', { hasText: '2024' })).toHaveCount(1)
  await season.focus()
  await expect(season).toBeFocused()
  await season.selectOption('2024')
  await expect(page).toHaveURL('/archive?season=2024')
  await expect(page.getByRole('status')).toHaveText('1 of 1 race replays available')
  await page.reload()
  await expect(season).toHaveValue('2024')
  await page.getByRole('link', { name: 'Watch 2024 São Paulo Grand Prix' }).click()
  await expect(page.locator('[data-replay-session="brazil-2024"]')).toBeVisible()
})

test('dry Monza search only ranks verified tyre plans by default', async ({ page }) => {
  await page.goto('/race-control?analysis=strategy')
  const find = page.getByRole('button', { name: 'Find strategies', exact: true })
  await find.click()
  const results = page.getByRole('table', { name: 'Simulated strategy results' })
  await expect(results.getByText('Tyre rules satisfied').first()).toBeVisible()
  await expect(results.getByText('Invalid tyre plan')).toHaveCount(0)
  await page.getByLabel('Max stops').selectOption('0')
  await find.click()
  await expect(page.getByRole('status')).toContainText('No verified tyre plans match')
  await page.getByLabel('Search mode').selectOption('hypothetical')
  await find.click()
  await expect(results.getByText('Invalid tyre plan').first()).toBeVisible()
})

test('the weekend roster reads recorded driver identities and team assignments', async ({ page }) => {
  await page.goto('/race/monza-2025')
  const field = page.getByRole('region', { name: 'Drivers and teams' })
  await expect(field).toContainText('20 drivers')
  await expect(field.getByRole('heading', { name: 'McLaren', exact: true })).toBeVisible()
  await expect(field.getByText('Lando NORRIS')).toBeVisible()
  await expect(field.getByRole('link', { name: 'Open Race Control' })).toHaveAttribute('href', '/race-control?session=monza-2025')
})

test('real race classification is read from the result artifact and hidden in spoiler mode', async ({ page }) => {
  await page.goto('/race/brazil-2024')
  const table = page.getByRole('table', { name: 'Recorded race classification' })
  await expect(table.getByRole('row').filter({ hasText: 'Max VERSTAPPEN' })).toContainText('26')
  await expect(table.getByRole('row').filter({ hasText: 'Nico HULKENBERG' })).toContainText('Disqualified')
  await page.getByRole('button', { name: 'Hide spoilers' }).click()
  await expect(table).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Drivers and teams' })).toBeVisible()
})

test('Telemetry Studio stacks real driving inputs on the same reference lap cursor', async ({ page }) => {
  await page.goto('/race-control?view=telemetry')
  const panel = page.getByRole('region', { name: 'Telemetry comparison' })
  await panel.getByRole('button', { name: 'Stack driving inputs' }).click()
  const stack = panel.getByRole('img', { name: /Throttle, brake and gear/ })
  await expect(stack.locator('path[d]:not([d=""])')).toHaveCount(6)
  await panel.getByRole('button', { name: 'Jump to reference lap' }).click()
  const primary = await panel.getByTestId('telemetry-cursor').getAttribute('x1')
  await expect(panel.getByTestId('telemetry-stack-cursor')).toHaveAttribute('x1', primary!)
})

test('theater transport leaves the 2D circuit and its controls in view', async ({ page }) => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport)
    await page.goto('/race/monza-2025/watch?view=2d&moment=openf1%3A9912%3Apit_stop%3A15')
    const circuit = page.getByRole('region', { name: 'Circuit position map' })
    await expect(page.getByTestId('state-clock')).toHaveAttribute('data-seconds', '4055.629')
    const map = await circuit.locator('.track-wrap').boundingBox()
    const tools = await circuit.getByRole('group', { name: 'Map controls' }).boundingBox()
    const dock = await page.locator('.desk-transport').boundingBox()
    expect(map && tools && dock).toBeTruthy()
    expect(map!.y + map!.height).toBeLessThanOrEqual(tools!.y)
    expect(tools!.y + tools!.height).toBeLessThanOrEqual(dock!.y)
  }
})
