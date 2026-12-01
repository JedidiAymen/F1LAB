import { expect, test } from '@playwright/test'

test('the showcase groups the full recorded roster and applies the selected race to profiles', async ({ page }) => {
  await page.goto('/grid/monza-2025')
  const entries = page.locator('.overdrive-driver-card')
  await expect(entries).toHaveCount(20)
  await page.getByRole('button', { name: 'Teams', exact: true }).click()
  await expect(page.locator('.overdrive-team-row')).toHaveCount(10)
  await expect(entries).toHaveCount(20)
  await page.getByRole('combobox', { name: 'Grand Prix' }).selectOption('monaco-2023')
  await expect(page).toHaveURL(/grid\/monaco-2023\?view=teams/)
  await expect(entries).toHaveCount(20)
  await page.getByRole('link', { name: /View Max Verstappen/i }).click()
  await expect(page.getByRole('link', { name: 'Follow in Race Theater' })).toHaveAttribute('href', '/race/monaco-2023/watch?driver=1&mode=focus')
  await expect(page.locator('.overdrive-driver-stats dd')).toHaveText(['P1', '78', '25'])
  await expect(page.getByRole('region', { name: 'Teammate comparison' })).toContainText('Sergio PEREZ')
})

test('driver profiles keep race results hidden when spoilers are disabled', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('f1lab-hide-spoilers', 'true'))
  await page.goto('/grid/monza-2025/1')
  await expect(page.getByRole('heading', { name: /Max Verstappen/i })).toBeVisible()
  await expect(page.getByText('Results are hidden by your spoiler preference.')).toBeVisible()
  await expect(page.locator('.overdrive-driver-stats')).toHaveCount(0)
})
