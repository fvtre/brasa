import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline/promises'

const require = createRequire(join(tmpdir(), 'brasa-qa-playwright', 'package.json'))
const { chromium } = require('playwright-core')
const publicOnly = process.argv.includes('--publico')
const base = process.env.BRASA_QA_URL || 'http://localhost:3000'
const date = process.env.BRASA_QA_FECHA || '2026-12-18'
const output = fileURLToPath(new URL('./Evidencia_Automatizada/', import.meta.url))
const run = new Date().toISOString().replace(/[:.]/g, '-')
await mkdir(output, { recursive: true })

const browser = await chromium.launch({ channel: 'chrome', headless: publicOnly })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } })
  const page = await context.newPage()
  const serviceName = 'QA Cobertura'
  const providerPath = '/proveedores/prueba-barra-chelas-2c76ba?categoria=fotografia'

  async function capture(label) {
    const path = join(output, run + '_' + label + '.png')
    await page.screenshot({
      path,
      fullPage: true,
      mask: [page.getByLabel(/^(dirección|nombre contacto|teléfono|email)/i)],
    })
    console.log('Captura: ' + path)
  }

  async function verifyLocator(locator, message) {
    await locator.waitFor({ state: 'visible' })
    assert.equal(await locator.count(), 1, message)
  }

  if (publicOnly) {
    await page.goto(new URL(providerPath, base).href)
    await verifyLocator(page.getByRole('heading', { name: serviceName, exact: true }), 'Servicio de prueba visible')
    await page.getByText('Servicio disponible en 2 comunas', { exact: true }).click()
    await verifyLocator(page.getByText('Paine', { exact: true }), 'Paine visible en cobertura')
    await verifyLocator(page.getByText('Puente Alto', { exact: true }), 'Puente Alto visible en cobertura')
    await capture('CP10_cobertura_publica')
    console.log('APROBADO CP-10 parcial: la ficha muestra Paine y Puente Alto.')
  } else {
    await page.goto(new URL('/login', base).href)
    const terminal = createInterface({ input: process.stdin, output: process.stdout })
    try {
      await terminal.question('Inicia sesión como PruebaCliente en Chrome. Luego vuelve aquí y pulsa Enter. ')
    } finally {
      terminal.close()
    }
    await page.goto(new URL(providerPath, base).href)
    const service = page.getByRole('heading', { name: serviceName, exact: true })
    const card = service.locator('xpath=ancestor::div[.//button][1]')
    const add = card.getByRole('button', { name: 'Agregar', exact: true })
    await add.click()
    await page.goto(new URL('/mi-evento', base).href)
    const numbers = page.locator('input[type=number]')
    assert.equal(await numbers.count(), 2, 'Se esperaban los campos de invitados y presupuesto')
    await numbers.nth(0).fill('6')
    await numbers.nth(1).fill('300000')
    await numbers.nth(1).press('Tab')
    await page.goto(new URL('/checkout', base).href)
    await verifyLocator(page.getByRole('heading', { name: 'Reserva tu evento', exact: true }), 'Checkout accesible')
    const commune = page.locator('select').filter({ has: page.getByRole('option', { name: 'Paine', exact: true }) })
    await commune.selectOption({ label: 'Paine' })
    const options = await commune.locator('option').evaluateAll(nodes => nodes.filter(node => node.value).map(node => node.value).sort())
    assert.deepEqual(options, ['Paine', 'Puente Alto'].sort())
    await capture('CP10_checkout')
    console.log('APROBADO CP-10 parcial: el checkout solo ofrece Paine y Puente Alto.')

    const dateInput = page.locator('input[type=date]')
    await dateInput.fill(date)
    const time = page.getByRole('button', { name: /^\d\d:\d\d$/ }).first()
    await time.click()
    await page.getByLabel(/^Dirección/).fill('Dirección ficticia QA')
    await page.getByLabel(/^Notas/).fill('Nota ficticia QA')
    await capture('CP11_antes')
    await page.reload()
    await verifyLocator(page.getByRole('heading', { name: 'Reserva tu evento', exact: true }), 'Checkout recargado')
    await commune.waitFor()
    await capture('CP11_despues')
    assert.equal(await commune.inputValue(), 'Paine')
    const summary = page.getByText('Resumen', { exact: true }).locator('..')
    const summaryText = await summary.innerText()
    for (const expected of [serviceName, '300.000', '78.000', '222.000']) assert.ok(summaryText.includes(expected), 'Falta en resumen: ' + expected)
    assert.match(summaryText, /Invitados\s+6\b/)
    assert.equal(await dateInput.inputValue(), '')
    assert.equal(await page.getByLabel(/^Dirección/).inputValue(), '')
    assert.equal(await page.getByLabel(/^Notas/).inputValue(), '')
    assert.equal(await time.count(), 0)
    console.log('APROBADO CP-11: selección, comuna y presupuesto persisten; fecha, hora, dirección y notas se reinician.')
  }
} finally {
  await browser.close()
}
