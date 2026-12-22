import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { Script } from 'node:vm'
import { addTweaks } from '../scripts/add-tweaks.mjs'

const source = `<!doctype html><html data-theme="light"><head><meta charset="utf-8"><style>
:root { --gap: 3px; --amount: #ea595f; --edge: 20px }
:root[data-theme="dark"] { --amount: #ff7778 }
:root[data-ryan-original] { --gap: 10px }
main { display: grid; gap: var(--gap); padding: var(--edge); color: var(--amount) }
</style></head><body><main data-ryan-measure="gap"><div>豆包</div><div>12月8日</div></main></body></html>`
const spacing = { label: '标题间隔', values: ['2px', '3px', '6px'], density: true }
const color = { label: '支出', color: true }
const config = { controls: { '--gap': spacing, '--amount': color }, grid: 4, theme: true, original: true }

test('generates a single offline script, including labels that look like HTML', () => {
  const out = addTweaks(source, { controls: { '--amount': { ...color, label: '</script><script>alert(1)</script>' } } })
  const scripts = [...out.matchAll(/<script>([\s\S]*?)<\/script>/gi)]
  assert.equal(scripts.length, 1)
  new Script(scripts[0][1])
  assert.ok(!out.includes('<script>alert(1)'))
  assert.throws(() => addTweaks(out, config))
})

test('rejects unrelated properties, broken or unused variables and invalid intervals', () => {
  for (const controls of [{}, { '--typo': spacing }, { color }, { '--gap': { ...spacing, values: ['4px','2px','8px'] } },
    { '--gap': { ...spacing, values: ['2px','3','4px'] } }, { '--amount': { ...color, density: true } }])
    assert.throws(() => addTweaks(source, { controls }))
  assert.throws(() => addTweaks(source.replace('var(--gap)', '2px'), config))
  assert.throws(() => addTweaks(source, { ...config, theme: 'dark' }))
  assert.throws(() => addTweaks(source, { ...config, grid: -1 }))
})

test('CLI preserves original and never replaces an existing output', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'tweaks-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  writeFileSync(join(cwd, 'a.html'), source)
  writeFileSync(join(cwd, 'config.json'), JSON.stringify(config))
  const run = dest => spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/add-tweaks.mjs', import.meta.url)),
    'a.html', 'config.json', dest], { cwd, encoding: 'utf8' })
  assert.equal(run('b.html').status, 0)
  assert.equal(run('b.html').status, 1)
  assert.equal(run('a.html').status, 1)
  assert.equal(readFileSync(join(cwd, 'a.html'), 'utf8'), source)
  assert.equal(readFileSync(join(cwd, 'b.html'), 'utf8'), addTweaks(source, config))
})

const { RYAN_DESIGN_SHELL: shell, RYAN_DESIGN_PLAYWRIGHT: driver } = process.env
test('preview handles narrow layouts, reset, copy fallback, original version, theme and locked spacing',
  { skip: !shell && !driver }, async t => {
    assert.equal(basename(realpathSync(shell)), 'chrome-headless-shell')
    const { chromium } = createRequire(import.meta.url)(driver)
    const browser = await chromium.launch({ headless: true, executablePath: shell })
    t.after(() => browser.close())
    const page = await browser.newPage({ viewport: { width: 320, height: 600 }, offline: true })
    page.setDefaultTimeout(3000)
    const errors = []
    page.on('pageerror', err => errors.push(err.message))
    const click = name => page.getByRole('button', { name, exact: true }).click()
    const gap = () => page.locator('main').evaluate(e => getComputedStyle(e).gap)
    await page.setContent(addTweaks(source, config))
    await click('调参')
    await click('宽松')
    assert.equal(await gap(), '6px')
    await click('标注')
    assert.equal(await page.locator('#overlay b').textContent(), 'gap 6px')
    await click('看原版')
    assert.equal(await gap(), '10px')
    await click('看调整')
    assert.equal(await gap(), '6px')
    await click('深色')
    assert.equal(await page.getByLabel('支出', { exact: true }).inputValue(), '#ff7778')
    await click('复制参数')
    assert.deepEqual(JSON.parse(await page.locator('textarea').inputValue()), { '--gap': '6px', '--amount': '#ff7778' })
    await click('移到顶部')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320)
    await click('重置')
    assert.equal(await gap(), '3px')
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light')
    await page.keyboard.press('Escape')
    assert.ok(await page.getByRole('button', { name: '调参' }).isVisible())
    await page.setContent(addTweaks(source, { controls: { '--amount': color } }))
    await click('调参')
    assert.equal(await page.getByRole('slider').count(), 0)
    assert.equal(await page.getByRole('button', { name: '紧凑' }).count(), 0)
    await page.locator('input[type=color]').fill('#202020')
    assert.equal(await gap(), '3px')
    assert.equal(await page.locator('main').evaluate(e => getComputedStyle(e).color), 'rgb(32, 32, 32)')
    await click('看初稿')
    assert.equal(await page.locator('main').evaluate(e => getComputedStyle(e).color), 'rgb(234, 89, 95)')
    assert.deepEqual(errors, [])
  })
