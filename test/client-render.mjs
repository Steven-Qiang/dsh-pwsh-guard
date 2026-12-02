import assert from 'node:assert/strict'
import { RULE_CATALOG } from '../dist/rules.js'

/**
 * Render check for the browser half. The real client loads `client.js` through
 * DSH's module loader, which supplies React and the slot services; this harness
 * supplies the same shape so a render-time mistake fails `npm test` instead of
 * blanking the row's Configure page.
 */

function createFakeReact() {
  const createElement = (type, props, ...children) => ({ type, props: props ?? {}, children })
  return {
    createElement,
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useRef: (initial) => ({ current: initial }),
  }
}

function walk(node, visit) {
  if (node === null || node === undefined || node === false) return
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit)
    return
  }
  if (typeof node !== 'object') return
  visit(node)
  if (typeof node.type === 'function') {
    walk(node.type(node.props ?? {}), visit)
    return
  }
  walk(node.children, visit)
}

function collectText(node) {
  const out = []
  walk(node, (item) => {
    if (item.type === 'div' || item.type === 'span' || item.type === 'label' || item.type === 'option' || item.type === 'button') {
      for (const child of item.children ?? []) if (typeof child === 'string') out.push(child)
    }
  })
  return out.join(' ')
}

function collectInputs(node) {
  const out = []
  walk(node, (item) => {
    if (item.type === 'input' || item.type === 'select') out.push(item.props)
  })
  return out
}

let loaded
globalThis.window = {
  __ModuleLoader__: {
    load: (config) => {
      loaded = config
    },
  },
}

await import(new URL('../client.js', import.meta.url).href)

assert.ok(loaded, 'client.js registers a module')
assert.equal(loaded.id, 'dsh-pwsh-guard')

const React = createFakeReact()
const module = loaded.factory((specifier) => {
  if (specifier === 'react') return React
  throw new Error('unexpected require: ' + specifier)
})
assert.deepEqual(module.inject, ['slots', 'configForms'])

const row = {
  enabled: true,
  language: 'zh',
  tools: ['pwsh'],
  disabledRules: ['read.Get-Content'],
  disabledGroups: ['sleep'],
  allowPatterns: ['^git commit'],
  rules: [{ pattern: 'git\\s+push\\s+--force', title: 'no force push' }],
}

let registration
const ctx = {
  configForms: {
    get: () => ({
      getSnapshot: () => ({ value: row }),
      subscribe: () => () => {},
      set: async () => {},
    }),
  },
  slots: {
    inject: (_name, register) => register(),
    register: (options, component) => {
      registration = { options, component }
    },
  },
}
module.apply(ctx)

assert.ok(registration, 'registers into plugins.row.config')
assert.equal(registration.options.name, 'plugins.row.config')
assert.equal(registration.options.key, 'dsh-pwsh-guard#pwsh-guard')

const snapshot = { value: row }
const page = registration.component({ view: 'page', form: { state: snapshot, mutate: async () => {} }, ctx })
const text = collectText(page)
assert.match(text, /dsh-pwsh-guard|Shell|命令|guard|拦截|规则/i)

const inputs = collectInputs(page)
const language = inputs.find((props) => props.id === 'pwg-language')
assert.equal(language?.value, 'zh', 'language select is seeded')

const toolChecks = inputs.filter((props) => props.type === 'checkbox')
assert.ok(toolChecks.some((props) => props.checked === true), 'a watched tool renders checked')
assert.ok(toolChecks.some((props) => props.checked === false), 'a tool outside the row renders unchecked')
assert.match(text, /\^git commit/, 'an allow pattern renders as a chip')

// The browser catalog must match the Host catalog exactly.
const clientCatalog = module.RULE_CATALOG
const hostIds = RULE_CATALOG.map((rule) => rule.id)
assert.deepEqual(clientCatalog.map((rule) => rule.id), hostIds, 'client catalog matches src/rules.ts')

const ruleChecks = inputs.filter((props) => String(props.id || '').startsWith('pwg-rule-'))
assert.equal(ruleChecks.length, hostIds.length, 'one switch per rule')
assert.equal(ruleChecks.find((props) => props.id === 'pwg-rule-read.Get-Content')?.checked, false, 'a disabled rule starts off')
assert.equal(ruleChecks.find((props) => props.id === 'pwg-rule-search.Select-String')?.checked, true, 'an enabled rule starts on')
assert.equal(ruleChecks.find((props) => props.id === 'pwg-rule-wait.Start-Sleep')?.checked, false, 'a rule in a disabled group starts off')
assert.equal(ruleChecks.find((props) => props.id === 'pwg-rule-search.recursive-enum')?.checked, false, 'a default-off rule starts off')
assert.deepEqual(
  clientCatalog.map((rule) => [rule.id, Boolean(rule.defaultOff)]),
  RULE_CATALOG.map((rule) => [rule.id, Boolean(rule.defaultOff)]),
  'client catalog mirrors the Host default-off flags',
)

// Switching a default-off rule on is carried by enabledRules.
{
  const enabledRow = { ...row, enabledRules: ['search.recursive-enum'] }
  const enabledPage = registration.component({ view: 'page', form: { state: { value: enabledRow }, mutate: async () => {} }, ctx })
  const enabledInputs = collectInputs(enabledPage)
  assert.equal(
    enabledInputs.find((props) => props.id === 'pwg-rule-search.recursive-enum')?.checked,
    true,
    'enabledRules switches a default-off rule on',
  )
}

// Extra rules, the rule filter, and the reset control are part of the page.
assert.ok(inputs.some((props) => props.value === 'git\\s+push\\s+--force'), 'an extra rule renders its pattern')
assert.ok(inputs.some((props) => /过滤规则|Filter rules/.test(props.placeholder || '')), 'the rule filter renders')
assert.match(text, /Reset|恢复默认/, 'a reset control renders')

// An invalid regex is reported and blocks the save.
{
  const bad = { ...row, allowPatterns: ['('] }
  const badPage = registration.component({ view: 'page', form: { state: { value: bad }, mutate: async () => {} }, ctx })
  assert.match(collectText(badPage), /正则无效|Invalid regex/, 'an invalid regex is reported')
  let saveDisabled = null
  walk(badPage, (item) => {
    if (item.type === 'button' && (item.children ?? []).some((child) => typeof child === 'string' && /保存|Save/.test(child))) {
      saveDisabled = item.props.disabled
    }
  })
  assert.equal(saveDisabled, true, 'save stays disabled while a regex is invalid')
}

// Summary view stays one line, and a missing settings service must not throw.
assert.ok(collectText(registration.component({ view: 'summary' })).length > 0)
assert.ok(collectText(registration.component({ view: 'page', ctx: { configForms: { get: () => undefined }, slots: {} } })).length > 0)

console.log('pwsh-guard client: 17 render checks passed')
