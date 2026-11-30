const fs = require('node:fs')
const { chromium } = require('playwright')
const [root, phase] = process.argv.slice(2)
const url = process.env.F1LAB_REVIEW_URL || 'http://127.0.0.1:5199'
const baseline = phase === 'before'
const desk = baseline ? '/' : '/race-control'
const output = `${root}/${phase}`
const screens = [
 ['control', null, null],
 ['telemetry', null, 'Compare laps'],
 ['strategy', 'Strategy', 'Strategy Lab'],
 ['counterfactual', 'Strategy', 'What-If Lab'],
 ['prediction', 'Research', 'Prediction Lab'],
 ['pace', 'Research', 'Race Pace'],
 ['driver-dna', 'Research', 'Driver DNA'],
 ['overtakes', 'Research', 'Overtakes'],
 ['reliability', 'Research', 'Overview'],
 ['forecast-agent', 'Research', 'Overview', 'Agent investigation replay'],
 ['paired-agent', 'Research', 'Overview', 'Paired agent study'],
]
if (!baseline) screens.push(['strategy-results', 'Strategy', 'Strategy Lab', null, null, 'Find strategies'], ['counterfactual-results', 'Strategy', 'What-If Lab', null, null, 'Run what-if'], ['radio', 'Radio Center', null], ['orbit', null, null, null, null, 'Open 3D view'])
if (!baseline) screens.unshift(['discovery', null, null, null, '/'], ['race-story', null, null, null, '/race/monza-2025'], ['fan-replay', null, null, null, '/race/monza-2025/watch?moment=openf1%3A9912%3Apit_stop%3A15'])
const requestedViews = process.env.F1LAB_REVIEW_VIEWS?.split(',')
const selectedScreens = requestedViews ? screens.filter(([name]) => requestedViews.includes(name)) : screens
;(async () => {
 fs.mkdirSync(output, { recursive: true })
 const browser = await chromium.launch()
 const errors = []
 for (const [form, width, height] of [['desktop', 1440, 900], ['mobile', 390, 844]]) {
   const page = await browser.newPage({viewport:{width,height}, reducedMotion:'reduce'})
   for (const [name, section, tab, anchor, path, control] of selectedScreens) {
     try {
       await page.goto(url + (path || desk))
       if (section) {
         await page.getByRole('button', {name:section,exact:true}).click({timeout:5000})
         if (tab) await page.getByRole('button', {name:tab,exact:true}).click({timeout:8000})
         if (!baseline && tab && tab !== 'Overview') await page.getByRole('heading', {
           name: {
             'Strategy Lab': /^strategy lab$/i, 'What-If Lab': /^what.if lab$/i, 'Prediction Lab': /prediction lab/i,
             'Race Pace': /race pace/i, 'Driver DNA': /can telemetry/i, 'Overtakes': /will the car behind/i,
           }[tab],
         }).first().waitFor({timeout:10000})
         if (control) {
           await page.getByRole('button', {name:control,exact:true}).click({timeout:10000})
           const results = control === 'Find strategies'
             ? page.getByRole('table', {name:'Simulated strategy results'})
             : page.getByRole('combobox', {name:'Inspect lap',exact:true})
           await results.waitFor({timeout:10000})
           await results.scrollIntoViewIfNeeded()
         }
         if (!baseline && section === 'Radio Center') await page.getByTestId('radio-center').waitFor({timeout:10000})
       } else if (!path) {
         const start = page.getByRole('button', {name:'Jump to race start'})
         await start.click({timeout:10000})
         if (!baseline) await page.waitForFunction(() => Number(document.querySelector('[data-testid="state-clock"]')?.getAttribute('data-seconds')) > 0)
         if (control) {
           const slider = page.getByRole('slider', {name:'Session time'})
           const track = page.locator('[data-slot="slider-track"]')
           const box = await track.boundingBox()
           if (box) await track.click({position:{x:box.width * .65,y:box.height * .5}})
           await slider.blur()
         }
         if (tab) await page.getByRole('tab', {name:tab,exact:true}).click()
         if (control) {
           await page.getByRole('button', {name:control,exact:true}).click()
           await page.getByRole('button', {name:'Top',exact:true}).waitFor()
         }
       }
       await page.waitForLoadState('networkidle', {timeout:5000}).catch(() => {})
       await page.evaluate(() => document.fonts.ready)
       if (name === 'discovery') await page.getByRole('link', {name:'Explore Monza 2025'}).waitFor({timeout:10000})
       if (anchor) await page.getByLabel(anchor, {exact:true}).scrollIntoViewIfNeeded({timeout:5000})
       const excess = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
       if (excess > 0) errors.push({name,form,overflow:excess})
       await page.screenshot({path:`${output}/${name}-${form}.png`, animations:'disabled'})
       console.log(form, name, 'captured')
     } catch (error) { errors.push({name,form,error:error.message.split('\n')[0]}) }
   }
   await page.close()
 }
 await browser.close()
 fs.writeFileSync(`${output}/observations.json`,JSON.stringify(errors,null,2))
 if (errors.some(e=>e.error)) process.exitCode=1
})().catch((error) => { console.error(error); process.exitCode=1 })
