const fs = require('node:fs/promises')
const path = require('node:path')
const { chromium } = require('playwright')

const output = path.resolve(process.argv[2] || 'data/processed/apex-phase-ii/browser')
const base = process.env.F1LAB_REVIEW_URL || 'http://127.0.0.1:5198'
const viewports = [[360, 800], [390, 844], [768, 1024], [1280, 800], [1440, 900], [1920, 1080]]
const race = '/race/monza-2025/watch?moment=openf1%3A9912%3Apit_stop%3A15'

async function capture() {
  await fs.mkdir(output, { recursive: true })
  const browser = await chromium.launch()
  const observations = []
  try {
    for (const [width, height] of viewports) {
      const viewport = { width, height }
      const recordVideo = [390, 1440].includes(width) ? { dir: output, size: viewport } : undefined
      const context = await browser.newContext({ viewport, reducedMotion: 'no-preference', recordVideo })
      const page = await context.newPage()
      const video = page.video()
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      const check = async (name) => {
        const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth))
        observations.push({ width, height, workspace: name, overflow })
        if (recordVideo || name === 'archive') await page.screenshot({ path: path.join(output, `${name}-${width}.png`) })
        if (overflow) throw new Error(`${name} overflowed by ${overflow}px at ${width}px`)
      }
      try {
        await page.goto(base)
        await page.getByRole('link', { name: 'Explore Monza 2025' }).waitFor()
        await page.waitForFunction(() => getComputedStyle(document.querySelector('.paper-hero-copy')).opacity === '1')
        await check('homepage')
        await page.getByRole('link', { name: 'Archive', exact: true }).click()
        await page.getByRole('combobox', { name: 'Season', exact: true }).selectOption('2024')
        await page.getByText('1 of 1 race replays available', { exact: true }).waitFor()
        await check('archive')
        await page.goto(base + race)
        await page.getByRole('region', { name: 'Circuit position map' }).waitFor()
        await page.getByRole('button', { name: 'Save moment', exact: true }).click()
        await page.getByRole('button', { name: /^Return to/ }).waitFor()
        await page.evaluate(() => window.scrollTo(0, 0))
        await check('theater')
        if (recordVideo) {
          const start = await page.getByTestId('state-clock').getAttribute('data-seconds')
          await page.getByRole('button', { name: 'Play replay', exact: true }).click()
          await page.waitForFunction(t => Number(document.querySelector('[data-testid="state-clock"]')?.dataset.seconds) > Number(t) + 1, start)
          await page.getByRole('button', { name: 'Pause replay', exact: true }).click()
        }
        await page.goto(base + '/race-control?analysis=strategy')
        await page.getByRole('button', { name: 'Find strategies', exact: true }).click()
        await page.getByRole('table', { name: 'Simulated strategy results' }).waitFor()
        await check('strategy')
        if (recordVideo) {
          await page.goto(base + '/race-control?view=telemetry')
          await page.getByRole('button', { name: 'Stack driving inputs' }).click()
          await page.getByRole('button', { name: 'Jump to reference lap' }).click()
          await page.getByTestId('telemetry-stack-cursor').waitFor({ state: 'attached' })
          await page.getByTestId('telemetry-input-stack').scrollIntoViewIfNeeded()
          await check('telemetry')
          await page.goto(base + race)
          await page.getByRole('button', { name: 'Open 3D view' }).click()
          await page.getByRole('button', { name: 'Follow', exact: true }).click()
          await page.locator('.circuit3d-car-label').waitFor()
          await page.locator('.circuit3d').scrollIntoViewIfNeeded()
          await check('follow')
        }
        if (errors.length) throw new Error(errors.join('\n'))
      } finally {
        await context.close()
        if (video) await video.saveAs(path.join(output, `interaction-${width}.webm`))
      }
    }
  } finally {
    await browser.close()
    await fs.writeFile(path.join(output, 'observations.json'), JSON.stringify(observations, null, 2) + '\n')
  }
}

capture().catch(error => { console.error(error); process.exitCode = 1 })
