const { chromium } = require('playwright')
const fs = require('node:fs/promises')
const path = require('node:path')

const base = process.env.F1LAB_REVIEW_URL ?? 'http://127.0.0.1:5208'
const output = path.resolve(process.argv[2] ?? 'docs/overdrive/photography')

async function capture() {
  await fs.mkdir(output, { recursive: true })
  const browser = await chromium.launch()
  try {
    for (const viewport of [{ width: 1440, height: 960 }, { width: 390, height: 844 }]) {
      const context = await browser.newContext({ viewport, reducedMotion: 'no-preference', recordVideo: { dir: output, size: viewport } })
      const page = await context.newPage()
      const video = page.video()
      const screenshot = async (name) => {
        await page.evaluate(() => document.fonts.ready)
        const width = await page.evaluate(() => document.documentElement.scrollWidth)
        if (width > viewport.width) throw new Error(`${name} overflows by ${width - viewport.width}px`)
        await page.screenshot({ path: path.join(output, `${name}-${viewport.width}.jpg`), type: 'jpeg', quality: 87 })
      }
      try {
        await page.goto(base)
        await page.locator('.od-opening-image img').evaluate(image => image.decode())
        await page.waitForTimeout(1450)
        await screenshot('homepage')
        await page.evaluate(() => window.scrollTo({ top: document.querySelector('.od-discover').offsetTop - 100, behavior: 'smooth' }))
        await page.waitForTimeout(900)
        await page.getByRole('button', { name: /Monaco/i }).click()
        await page.getByRole('link', { name: 'Watch 2023 Monaco Grand Prix' }).waitFor()
        await page.waitForTimeout(620)
        await screenshot('race-picker')
        await page.getByRole('link', { name: 'The grid', exact: true }).click()
        const feature = page.getByRole('region', { name: 'Featured drivers' })
        await feature.getByRole('button', { name: /Feature Lando Norris/i }).click()
        await page.waitForTimeout(700)
        await screenshot('drivers')
        await feature.getByRole('link', { name: 'Driver profile' }).click()
        await page.getByRole('link', { name: 'Follow in Race Theater' }).waitFor()
        await page.waitForTimeout(740)
        await screenshot('profile')
        await page.getByRole('link', { name: 'View constructor', exact: true }).click()
        await page.getByRole('heading', { name: 'McLaren', exact: true }).waitFor()
        await page.locator('.overdrive-constructor img').first().evaluate(image => image.decode())
        await page.waitForTimeout(500)
        await screenshot('constructors')
        for (const slug of ['monza-2025', 'monaco-2023', 'brazil-2024']) {
          await page.goto(`${base}/race/${slug}`)
          await page.locator('.od-race-hero-art').evaluate(image => image.decode())
          await page.waitForTimeout(800)
          await screenshot(slug)
        }
      } finally {
        await context.close()
        await video.saveAs(path.join(output, `journey-${viewport.width}.webm`))
        await video.delete()
      }
    }
  } finally {
    await browser.close()
  }
}

capture().catch(error => { console.error(error); process.exitCode = 1 })
