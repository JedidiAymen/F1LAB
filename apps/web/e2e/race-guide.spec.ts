import { expect, test } from '@playwright/test'

test('race guides use weekend art and link each weekend’s replay, radio and constructors', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const [slug, scene] of [['monza-2025', 'monza'], ['brazil-2024', 'brazil'], ['monaco-2023', 'monaco']]) {
    await page.goto(`/race/${slug}`)
    const chapterLinks = page.getByRole('navigation', { name: 'Race chapters' })
    await expect(page.locator('.od-race-hero-art')).toHaveAttribute('src', `/overdrive/${scene}.webp`)
    await expect(page.getByRole('link', { name: 'Play from start' })).toHaveAttribute('href', `/race/${slug}/watch`)
    await expect(chapterLinks.getByRole('link', { name: 'Radio Center' })).toHaveAttribute('href', `/race/${slug}/watch?radio=1`)
    await expect(chapterLinks.getByRole('link', { name: 'Constructors' })).toHaveAttribute('href', `/constructors/${slug}`)
    const fieldLink = chapterLinks.getByRole('link', { name: 'Race grid' })
    await fieldLink.focus()
    await fieldLink.press('Enter')
    await expect(page).toHaveURL(`/race/${slug}#race-field`)
    await expect(page.getByRole('region', { name: 'Drivers and teams' })).toContainText('20 drivers')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  }
})
