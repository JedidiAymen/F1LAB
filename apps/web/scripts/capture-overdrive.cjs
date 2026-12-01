const { chromium } = require('playwright')
const fs = require('node:fs/promises')
const path = require('node:path')

const base = process.env.F1LAB_REVIEW_URL || 'http://127.0.0.1:5207'
const args = process.argv.slice(2)
const output = path.resolve(args.find(argument => !argument.startsWith('--')) || 'docs/overdrive/review')
const videoOnly = args.includes('--video-only')
const viewports = [[1440, 1000], [390, 844]]

async function capture() {
  await fs.mkdir(output, { recursive: true })
  const browser = await chromium.launch()
  const findings = []
  try {
    for (const [width, height] of viewports) {
      const viewport = { width, height }
      const context = await browser.newContext({ viewport, reducedMotion: 'no-preference', recordVideo: { dir: output, size: viewport } })
      const page = await context.newPage()
      const video = page.video()
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      const shot = async (screen, fullPage = false) => {
        await page.evaluate(() => document.fonts.ready)
        const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth))
        findings.push({ width, height, screen, overflow })
        if (!videoOnly) await page.screenshot({ path: path.join(output, `${screen}-${width}.jpg`), type: 'jpeg', quality: 89, fullPage })
        if (overflow) throw new Error(`${screen} overflow at ${width}px: ${overflow}`)
        // Hold captured views briefly so viewers can see the interaction settle in the recording.
        await page.waitForTimeout(800)
      }
      try {
        await page.goto(base)
        await page.getByRole('link', { name: 'Explore Monza 2025' }).waitFor()
        await page.locator('.od-opening-image img').evaluate(image => image.decode())
        await page.locator('.od-roster-stat').first().waitFor()
        await page.waitForFunction(() => getComputedStyle(document.querySelector('.od-opening-image')).clipPath === 'none')
        await shot('homepage', true)
        if (width === 1440) {
          for (const [name, screen] of [['Monaco', 'monaco'], ['São Paulo', 'brazil']]) {
            const picker = page.locator('.od-race-picker')
            await picker.getByRole('button', { name: new RegExp(name, 'i') }).click()
            await picker.locator('article svg[role="img"]').waitFor()
            await picker.locator('article img').nth(1).waitFor({ state: 'detached' })
            await picker.locator('article img').evaluate(image => image.decode())
            await picker.locator('article').evaluate(article =>
              Promise.all(article.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {}))))
            if (!videoOnly) await picker.screenshot({ path: path.join(output, `grand-prix-${screen}.jpg`), type: 'jpeg', quality: 89 })
          }
          await page.locator('.od-race-picker').getByRole('button', { name: /Monza/i }).click()
        }
        await page.getByRole('link', { name: 'The grid', exact: true }).click()
        await page.getByRole('link', { name: /View Lando Norris/i }).waitFor()
        await shot('drivers', true)
        if (width === 1440) {
          await page.getByRole('button', { name: 'Teams', exact: true }).click()
          await page.locator('.overdrive-team-row').first().waitFor()
          await shot('teams', true)
          await page.getByRole('button', { name: 'Drivers', exact: true }).click()
        }
        await page.getByRole('link', { name: /View Lando Norris/i }).click()
        await page.getByRole('link', { name: 'Follow in Race Theater' }).waitFor()
        await page.getByRole('link', { name: 'Follow in Race Theater' }).evaluate(() => Promise.all(document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => {}))))
        await shot('profile', true)
        await page.getByRole('link', { name: 'Back to grid' }).click()
        await page.getByRole('combobox', { name: 'Grand Prix' }).selectOption('monaco-2023')
        await page.getByRole('link', { name: /View Fernando Alonso/i }).waitFor()
        await page.waitForTimeout(800)
        await page.getByRole('combobox', { name: 'Grand Prix' }).selectOption('monza-2025')
        await page.getByRole('link', { name: /View Lando Norris/i }).click()
        await page.getByRole('link', { name: 'Follow in Race Theater' }).click()
        await page.getByTestId('state-clock').waitFor()
        await page.locator('.circuit3d canvas').waitFor()
        const pause = page.getByRole('button', { name: 'Pause replay', exact: true })
        if (await pause.isVisible()) await pause.click()
        await page.locator('summary').filter({ hasText: 'Key moments' }).click()
        await page.getByRole('button', { name: /Norris loses time in the pits/i }).click()
        await page.waitForFunction(() => document.querySelector('[data-testid="state-clock"]')?.getAttribute('data-seconds') === '4055.629')
        await page.evaluate(() => window.scrollTo(0, 0))
        await page.getByRole('button', { name: 'Broadcast', exact: true }).click()
        await page.locator('.circuit3d[data-camera="overview"] canvas').waitFor()
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
        await shot('theater')
        const select = page.getByRole('combobox', { name: 'Follow driver' })
        if (await select.isVisible()) await select.selectOption('4')
        const modes = ['Top', 'Follow', 'Chase', 'Battle']
        for (const mode of modes) {
          const camera = page.locator('.circuit3d').getByRole('button', { name: mode, exact: true })
          await camera.click()
          await page.waitForFunction(view => document.querySelector('.circuit3d')?.getAttribute('data-camera') === view, mode.toLowerCase())
          await page.waitForTimeout(650)
          if (mode === 'Follow') {
            await page.getByRole('button', { name: 'Play replay', exact: true }).click()
            const before = Number(await page.getByTestId('state-clock').getAttribute('data-seconds'))
            await page.waitForFunction(time => Number(document.querySelector('[data-testid="state-clock"]')?.getAttribute('data-seconds')) > time + 1.2, before)
            await page.getByRole('button', { name: 'Pause replay', exact: true }).click()
          }
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
          if (width === 1440 || mode === 'Follow') await shot(`camera-${mode.toLowerCase()}`)
        }
        if (errors.length) throw new Error(errors.join('\n'))
      } finally {
        await context.close()
        await video.saveAs(path.join(output, `journey-${width}.webm`))
        await video.delete()
      }
    }
  } finally {
    await browser.close()
    await fs.writeFile(path.join(output, 'viewport.json'), JSON.stringify(findings, null, 2) + '\n')
  }
}

capture().catch(error => { console.error(error); process.exitCode = 1 })
