const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const ts = require('typescript')

const modules = new Map()
function loadSource(name) {
  if (modules.has(name)) return modules.get(name)
  const source = readFileSync(join(__dirname, '..', '..', 'lib', name + '.ts'), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } })
  const exports = {}
  function resolveSource(specifier) {
    return loadSource(specifier.replace(/^@\/lib\//, ''))
  }
  new Function('require', 'exports', outputText)(resolveSource, exports)
  modules.set(name, exports)
  return exports
}

const { calculateBookingPaymentPlan } = loadSource('payment-plan')
const booking = { eventDate: '2026-12-18', eventTime: '18:00', total: 100000 }
const cases = [
  { id: 'CP-16 anticipo', now: '2026-12-04T15:00:00Z', paid: 0, stage: 'deposit', amount: 30000 },
  { id: 'CP-16 saldo', now: '2026-12-10T15:00:00Z', paid: 30000, stage: 'balance', amount: 70000 },
  { id: 'CP-16 saldo liquidado', now: '2026-12-10T15:00:00Z', paid: 100000, stage: 'balance', amount: 0 },
  { id: 'CP-17 justo antes del limite', now: '2026-12-13T20:59:59Z', paid: 0, stage: 'deposit', amount: 30000 },
  { id: 'CP-17 exactamente a cinco dias', now: '2026-12-13T21:00:00Z', paid: 0, stage: 'full', amount: 100000 },
  { id: 'CP-17 dentro de cinco dias', now: '2026-12-14T15:00:00Z', paid: 0, stage: 'full', amount: 100000 },
]
for (const test of cases) {
  const result = calculateBookingPaymentPlan({ ...booking, now: new Date(test.now), paidAmount: test.paid })
  assert.deepEqual([result.stage, result.amountDueNow], [test.stage, test.amount], test.id)
  if (result.stage !== 'full') assert.equal(result.balanceDueAt, '2026-12-13T21:00:00.000Z', test.id)
  console.log('APROBADO | ' + test.id + ' | etapa=' + result.stage + ' | CLP=' + result.amountDueNow)
}
