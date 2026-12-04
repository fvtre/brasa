import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline/promises'

const require = createRequire(join(tmpdir(), 'brasa-qa-playwright', 'package.json'))
const { chromium } = require('playwright-core')
const base = new URL('http://localhost:3000')
const decision = process.argv.includes('--rechazar') ? 'rechazo' : 'aceptacion'
const execute = process.argv.includes('--ejecutar')
const label = 'QA BRASA — Flujo ' + decision
const run = new Date().toISOString().replace(/[:.]/g, '-')
const output = fileURLToPath(new URL('./Evidencia_Automatizada/' + run + '_CP14_CP15/', import.meta.url))
const report = { fecha: new Date().toISOString(), ambiente: base.origin, escenario: decision, estado: 'bloqueado', pasos: [], capturas: [] }
await mkdir(output, { recursive: true })

const browser = await chromium.launch({ channel: 'chrome', headless: false })
const terminal = createInterface({ input: process.stdin, output: process.stdout })

async function capture(page, name) {
  const file = name + '.png'
  await page.screenshot({
    path: join(output, file),
    fullPage: false,
    mask: [
      page.getByLabel(/^(dirección|nombre contacto|teléfono|email|notas)/i),
      page.getByText(/@|\+56|^Dirección:/i),
      page.locator('input[type=email],input[type=password],input[autocomplete=one-time-code]'),
    ],
  })
  report.capturas.push(file)
}

async function setup(role) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1050 } })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  await page.goto(new URL('/login', base).href)
  await terminal.question('Inicia sesión como ' + role + ' en la ventana nueva. Completa MFA si aparece y pulsa Enter aquí. ')
  return page
}

async function requireRole(page, role) {
  const response = await page.request.get(new URL('/api/auth/me', base).href)
  assert.equal(response.status(), 200, 'No se pudo verificar la sesión')
  const data = await response.json()
  assert.equal(data.profile?.role, role, 'Rol inesperado')
  assert.equal(data.profile?.active, true, 'Cuenta inactiva')
  assert.equal(data.profile?.full_name, role === 'cliente' ? 'PruebaCliente' : 'PruebaPrestador', 'Usa la cuenta de pruebas indicada')
}

try {
  const provider = await setup('PruebaPrestador')
  await requireRole(provider, 'prestador')
  await provider.goto(new URL('/prestador/dashboard#solicitudes', base).href)
  assert.equal(new URL(provider.url()).pathname, '/prestador/dashboard', 'Abre el panel de prestador después de completar MFA')
  const client = await setup('PruebaCliente')
  await requireRole(client, 'cliente')
  await terminal.question('En la ventana del cliente, agrega solo el servicio QA del prestador de prueba y deja listo el checkout sin enviarlo. Luego pulsa Enter aquí. ')
  assert.equal(new URL(client.url()).origin, base.origin)
  assert.equal(new URL(client.url()).pathname, '/checkout')
  const summary = client.getByRole('heading', { name: 'Resumen', exact: true }).locator('..')
  const summaryText = await summary.innerText()
  assert.match(summaryText, /Prueba Barra Chelas/i)
  assert.match(summaryText, /QA (BRASA|Cobertura|Rechazo)/i)
  assert.match(summaryText, /Servicios\s+1\b/)
  const eventName = client.getByLabel('Nombre del evento', { exact: true })
  await eventName.fill(label)
  await client.getByLabel(/^Dirección/).fill('Dirección ficticia QA')
  const submit = client.getByRole('button', { name: 'Confirmar solicitud', exact: true })
  assert.equal(await submit.isEnabled(), true, 'Completa comuna, fecha y horario')
  await summary.scrollIntoViewIfNeeded()
  await capture(client, '01_checkout')
  report.pasos.push('Checkout preparado con una sola selección de QA.')
  if (execute) {
    const confirmation = await terminal.question('Se creará una solicitud de prueba y se ejecutará ' + decision + '. Escribe EJECUTAR para continuar: ')
    assert.equal(confirmation.trim(), 'EJECUTAR', 'Ejecución cancelada antes de enviar')
    await submit.click()
    await client.waitForURL(/\/cliente\/dashboard\?created=BR-[A-Z0-9]+/)
    const code = new URL(client.url()).searchParams.get('created')
    report.codigo = code
    const link = client.locator('a[href="/mis-reservas/' + code + '"]')
    await link.waitFor()
    await link.scrollIntoViewIfNeeded()
    await capture(client, '02_reserva_creada')
    report.pasos.push('CP-14: solicitud creada y visible con código ' + code + '.')

    await provider.reload()
    const card = provider.locator('div.min-w-0.rounded-xl.border.p-4').filter({ hasText: code })
    assert.equal(await card.count(), 1, 'Debe existir una sola tarjeta del código nuevo')
    const action = decision === 'aceptacion' ? 'Aceptar' : 'Rechazar'
    await card.getByRole('button', { name: action, exact: true }).click()
    await provider.getByRole('button', { name: 'Sí, ' + action.toLowerCase(), exact: true }).click()
    const providerStatus = decision === 'aceptacion' ? 'Confirmada' : 'Rechazada'
    const badge = card.getByText(providerStatus, { exact: true })
    await badge.waitFor()
    await badge.scrollIntoViewIfNeeded()
    await capture(provider, '03_decision_prestador')
    report.pasos.push('CP-15 prestador: ' + providerStatus + '.')

    await client.goto(new URL('/mis-reservas/' + code, base).href)
    const expected = decision === 'aceptacion' ? /esperando pago|pagar anticipo|pendiente de pago/i : /^Rechazada$/i
    const clientStatus = client.getByText(expected).first()
    await clientStatus.waitFor()
    await clientStatus.scrollIntoViewIfNeeded()
    await capture(client, '04_estado_cliente')
    report.pasos.push('CP-15 cliente: ' + (await clientStatus.innerText()) + '.')
    report.estado = 'aprobado para este escenario'
  } else {
    report.estado = 'preparado; envío y decisión sin ejecutar'
  }
} catch (error) {
  report.error = error.message.split('\n')[0]
  process.exitCode = 1
} finally {
  terminal.close()
  await writeFile(join(output, 'resultado.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify(report, null, 2))
  await browser.close()
}
