import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'

const usage = 'node scripts/add-tweaks.mjs <input.html> <controls.json> <output.html>'
const object = x => typeof x === 'object' && x !== null && !Array.isArray(x)

function validate(config, html) {
  if (!object(config) || !object(config.controls) || !Object.keys(config.controls).length)
    throw Error('请在 controls 中列出允许调整的 CSS 变量')
  for (const key of Object.keys(config))
    if (!['controls', 'theme', 'grid', 'original'].includes(key)) throw Error('未知选项 ' + key)
  for (const key of ['theme', 'original'])
    if (key in config && typeof config[key] !== 'boolean') throw Error(key + ' 应为布尔值')
  if ('grid' in config && (!Number.isInteger(config.grid) || config.grid < 2 || config.grid > 128))
    throw Error('grid 应为 2 到 128 的整数')
  for (const [name, item] of Object.entries(config.controls)) {
    if (!/^--[a-zA-Z_][\w-]*$/.test(name) || !object(item) || typeof item.label !== 'string' || !item.label.trim())
      throw Error('无效的变量或标签 ' + name)
    if (!new RegExp(name + '\\s*:').test(html) || !new RegExp('var\\(\\s*' + name + '\\s*[,)]').test(html))
      throw Error('请在自包含原稿中声明并使用 ' + name)
    if (Object.keys(item).some(key => !['label', 'values', 'density', 'color'].includes(key)) ||
        ['color', 'density'].some(key => key in item && typeof item[key] !== 'boolean'))
      throw Error('无效的控件配置 ' + name)
    if (item.color) {
      if (item.density || item.values) throw Error('颜色控件不支持密度或刻度 ' + name)
      continue
    }
    const { values } = item
    if (!Array.isArray(values) || values.length < (item.density ? 3 : 2) ||
        values.some(v => typeof v !== 'string' || !/^\d+(?:\.\d+)?(?:px|rem|em|%)?$/.test(v) ||
          v.replace(/^[\d.]+/, '') !== values[0].replace(/^[\d.]+/, '')) ||
        values.some((v, i) => i && parseFloat(v) <= parseFloat(values[i - 1])))
      throw Error('请提供同单位的递增刻度 ' + name)
  }
}

export function addTweaks(html, config) {
  if (/id\s*=\s*["']ryan-tweaks["']/i.test(html)) throw Error('此稿已有调参面板')
  const end = html.search(/<\/body\s*>\s*(?:<\/html\s*>)?\s*$/i)
  if (end === -1) throw Error('原稿缺少 </body>')
  validate(config, html)
  const panel = readFileSync(new URL('../assets/tweaks.html', import.meta.url), 'utf8')
  const json = JSON.stringify(config).replaceAll('<', '\\u003c')
  return html.slice(0, end) + panel.replace('/*CONFIG*/', () => json) + html.slice(end)
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    const [input, config, output, extra] = process.argv.slice(2)
    if (input === '--help') console.log(usage)
    else {
      if (!output || extra || !/\.html?$/i.test(output)) throw Error(usage)
      if (dirname(resolve(input)) !== dirname(resolve(output))) throw Error('输出与原稿应在同一目录，保留资源相对路径')
      const html = addTweaks(readFileSync(input, 'utf8'), JSON.parse(readFileSync(config, 'utf8')))
      writeFileSync(output, html, { flag: 'wx' })
    }
  } catch (error) {
    console.error('ryan-design:', error.message)
    process.exitCode = 1
  }
}
