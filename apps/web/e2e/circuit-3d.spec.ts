import { expect, test } from '@playwright/test'

test('the 3D follow camera uses the selected car and the committed replay clock', async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/race/monza-2025/watch?moment=openf1%3A9912%3Apit_stop%3A15')
  const clock = page.getByTestId('state-clock')
  await expect(clock).toHaveAttribute('data-seconds', '4055.629')

  await page.getByRole('button', { name: 'Open 3D view' }).click()
  const circuit = page.locator('.circuit3d')
  const follow = circuit.getByRole('button', { name: 'Follow', exact: true })
  await follow.click()
  await expect(follow).toHaveAttribute('aria-pressed', 'true')
  const label = circuit.locator('.circuit3d-car-label')
  await expect(label).toHaveText('NOR')
  await expect(label).toBeVisible()
  await expect.poll(async () => {
    const viewport = await circuit.boundingBox()
    const marker = await label.boundingBox()
    if (!viewport || !marker) return false
    const x = marker.x + marker.width / 2 - viewport.x
    const y = marker.y + marker.height / 2 - viewport.y
    return Math.abs(x - viewport.width / 2) < 20 && Math.abs(y - viewport.height / 2) < 50
  }).toBe(true)
  await expect(circuit.locator('.circuit3d-focus')).toContainText(/Measured XY|Estimated XY/)
  await expect(circuit.getByText('Schematic width and elevation')).toBeVisible()
  await circuit.screenshot({ path: info.outputPath('monza-follow.png') })

  await page.getByRole('combobox', { name: 'Follow driver' }).selectOption('81')
  await expect(label).toHaveText('PIA')
  await expect(clock).toHaveAttribute('data-seconds', '4055.629')

  await page.getByRole('button', { name: 'Forward 10 seconds' }).click()
  await expect(clock).toHaveAttribute('data-seconds', '4065.629')
  await expect(follow).toHaveAttribute('aria-pressed', 'true')
  await expect(label).toHaveText('PIA')
})
