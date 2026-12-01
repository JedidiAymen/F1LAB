const fs = require('node:fs/promises')
const path = require('node:path')
const { chromium } = require('playwright')

const output = path.resolve(process.argv[2] || 'data/processed/apex-phase-ii/circuit-benchmark.json')
const base = process.env.F1LAB_REVIEW_URL || 'http://127.0.0.1:5198'
const race = '/race/monza-2025/watch?moment=openf1%3A9912%3Apit_stop%3A15'
const viewport = { width: 1440, height: 900 }

async function run() {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport, reducedMotion: 'no-preference' })
    await page.goto(base)
    const renderer = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2')
      const info = gl?.getExtension('WEBGL_debug_renderer_info')
      return gl && info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null
    })
    const samples = []
    const modes = ['2D', 'Orbit', 'Follow']
    for (let repeat = 0; repeat < modes.length; repeat++) {
      for (const mode of [...modes.slice(repeat), ...modes.slice(0, repeat)]) {
        await page.goto(base + race)
        const clock = page.getByTestId('state-clock')
        await page.waitForFunction(() => document.querySelector('[data-testid="state-clock"]')?.dataset.seconds === '4055.629')
        if (mode !== '2D') {
          await page.getByRole('button', { name: 'Open 3D view' }).click()
          await page.getByRole('button', { name: mode, exact: true }).click()
          await page.locator('.circuit3d-car-label').waitFor()
        }
        await page.getByRole('button', { name: 'Play replay' }).click()
        await page.waitForFunction(() => Number(document.querySelector('[data-testid="state-clock"]')?.dataset.seconds) >= 4056.2)
        const start = Number(await clock.getAttribute('data-seconds'))
        const intervals = await page.evaluate(() => new Promise(resolve => {
          const samples = []
          requestAnimationFrame(first => {
            let previous = first
            function measure(now) {
              samples.push(now - previous)
              previous = now
              if (now - first < 1750) requestAnimationFrame(measure)
              else resolve(samples)
            }
            requestAnimationFrame(measure)
          })
        }))
        const end = Number(await clock.getAttribute('data-seconds'))
        await page.getByRole('button', { name: 'Pause replay' }).click()
        if (!(end > start)) throw new Error(`Replay did not advance in ${mode}`)
        const sorted = [...intervals].sort((a, b) => a - b)
        const percentile = percent => sorted[Math.ceil(sorted.length * percent) - 1]
        samples.push({ mode, repeat: repeat + 1, intervals: intervals.length,
          median_ms: percentile(0.5), p95_ms: percentile(0.95), replay_seconds: end - start })
      }
    }
    await fs.mkdir(path.dirname(output), { recursive: true })
    await fs.writeFile(output, JSON.stringify({
      browser: browser.version(), renderer, viewport, session: 'monza-2025', samples,
    }, null, 2) + '\n')
  } finally {
    await browser.close()
  }
}

run().catch(error => { console.error(error); process.exitCode = 1 })
