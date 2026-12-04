import { createRequire } from 'node:module'
import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(join(tmpdir(), 'brasa-qa-playwright', 'package.json'))
const { chromium } = require('playwright-core')
const base = process.env.BRASA_QA_URL || 'http://localhost:3000'
const output = fileURLToPath(new URL('./Evidencia_Automatizada/', import.meta.url))
const run = new Date().toISOString().replace(/[:.]/g, '-')
const results = []
await mkdir(output, { recursive: true })

const browser = await chromium.launch({ channel: 'chrome' })
try {
  for (const width of [360, 390, 768, 1440]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      deviceScaleFactor: 1,
      isMobile: width < 1024,
      hasTouch: width < 1024,
    })
    try {
      const page = await context.newPage()
      const response = await page.goto(new URL('/proveedores', base).href)
      await page.getByRole('heading', { name: 'Prestadores', exact: true }).waitFor()
      await page.evaluate(() => document.fonts.ready)
      const metrics = await page.evaluate(() => ({
        viewport: window.innerWidth,
        pageWidth: document.documentElement.scrollWidth,
      }))
      const filename = run + '_CP23_Catalogo_' + width + 'px.png'
      await page.screenshot({ path: join(output, filename), fullPage: true })
      const passed = response.status() === 200 && metrics.viewport === width && metrics.pageWidth <= width
      results.push({ width, http: response.status(), ...metrics, passed, filename })
    } catch (error) {
      results.push({ width, blocked: true, error: error.message.split('\n')[0] })
    } finally {
      await context.close()
    }
  }
} finally {
  await browser.close()
}

const report = { date: new Date().toISOString(), url: new URL('/proveedores', base).href, results }
await writeFile(join(output, run + '_CP23_Resultados.json'), JSON.stringify(report, null, 2) + '\n')
console.log(JSON.stringify(report))
if (results.some(result => !result.passed)) process.exitCode = 1
