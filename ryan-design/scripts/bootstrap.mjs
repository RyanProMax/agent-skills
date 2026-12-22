import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const originDefault = 'https://github.com/RyanProMax/agent-skills.git'
const home = os.homedir()
const state = path.resolve(process.env.XDG_STATE_HOME || path.join(home, '.local/state'), 'ryan-design')
const revisions = path.join(state, 'revisions')
const mirror = path.join(state, 'repo.git')
const current = path.join(state, 'current')
const skillLink = path.join(home, '.agents/skills/ryan-design')
const label = 'com.ryan-design.update'
const usage = 'Usage: bootstrap install [--agents-file PATH] [--launchd] [--origin PATH] | bootstrap update'

const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', DISABLE_TELEMETRY: '1' }

function run(command, args, { cwd, capture = false } = {}) {
  const result = spawnSync(command, args, {
    cwd, env, encoding: 'utf8',
    stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'],
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`${command} ${args[0]} failed (${result.signal || result.status})`)
  }
  return result.stdout?.trim()
}

function stat(file) {
  return fs.lstatSync(file, { throwIfNoEntry: false })
}

function checkLink(file, accepts) {
  const entry = stat(file)
  if (!entry) return false
  if (!entry.isSymbolicLink() || !accepts(fs.readlinkSync(file))) {
    throw new Error(`Unmanaged entry at ${file}. Move it aside before retrying.`)
  }
  return true
}

// Stage replacements on the same filesystem so rename is atomic.
function replace(file, write) {
  const temp = fs.mkdtempSync(path.join(path.dirname(file), '.ryan-design-'))
  try {
    const staged = path.join(temp, 'entry')
    write(staged)
    fs.renameSync(staged, file)
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
}

function verifyRevision(dir) {
  const files = [
    ['SKILL.md'],
    ['scripts/bootstrap'],
    ['scripts/bootstrap.mjs'],
    ['scripts/design-audit.mjs'],
    ['scripts/add-tweaks.mjs'],
    ['assets/tweaks.html'],
    ...['ui-drafts', 'preferences', 'design-tokens', 'spacing-layout', 'platform-guidelines',
      'component-reuse', 'tweaks', 'visual-qa'].map(name => ['references/' + name + '.md']),
    ['.agents/skills/hallmark/SKILL.md'],
    ['.agents/skills/hallmark/scripts/sloplint.mjs'],
    ['.agents/skills/impeccable/SKILL.md'],
    ['.agents/skills/impeccable/scripts/impeccable', '.agents/skills/impeccable/scripts/context.mjs'],
  ]
  const root = fs.realpathSync(dir)
  for (const choices of files) {
    const valid = choices.some(relative => {
      const file = path.join(dir, relative)
      const entry = fs.statSync(file, { throwIfNoEntry: false })
      return entry?.isFile() && entry.size > 0 && fs.realpathSync(file).startsWith(root + path.sep)
    })
    if (!valid) throw new Error(`Missing or invalid installed file: ${choices.join(' or ')}`)
  }
  fs.accessSync(path.join(dir, 'scripts/bootstrap'), fs.constants.X_OK)
}

function prepareRoute(agents) {
  // Resolve the selected file, including a symlink whose target is not created yet.
  let file = path.resolve(agents)
  for (let hops = 0; stat(file)?.isSymbolicLink(); hops++) {
    if (hops === 40) throw new Error(`Too many symlinks resolving ${agents}`)
    const parent = fs.realpathSync(path.dirname(file))
    file = path.resolve(parent, fs.readlinkSync(file))
  }
  const entry = stat(file)
  if (entry && !entry.isFile()) throw new Error(`Expected a regular AGENTS.md file at ${file}`)
  const original = entry ? fs.readFileSync(file, 'utf8') : ''
  const begin = '<!-- ryan-design:begin -->'
  const end = '<!-- ryan-design:end -->'
  const skill = '~/.agents/skills/ryan-design/SKILL.md'
  const rule = '- 主线程接到页面或交互出稿、改版、原型、配色变体或已有设计稿的视觉调整时，默认先读 `' + skill + '`，按其中对应流程出稿。用户明确指定其他技能或要求直接实现定稿时，按用户要求执行。'
  const eol = original.includes('\r\n') ? '\r\n' : '\n'
  const lines = original.split(/\r?\n/)
  const starts = lines.flatMap((line, index) => line === begin ? [index] : [])
  const ends = lines.flatMap((line, index) => line === end ? [index] : [])
  let updated
  if (starts.length || ends.length) {
    if (starts.length !== 1 || ends.length !== 1 || starts[0] >= ends[0]) {
      throw new Error(`Invalid ryan-design routing markers in ${file}`)
    }
    const block = [begin, '## 产品 UI 设计稿', '', rule, end].join(eol)
    updated = original.replace(/^<!-- ryan-design:begin -->\r?\n[\s\S]*?^<!-- ryan-design:end -->(?=\r?$)/m, () => block)
  } else {
    // Match the existing default rule without changing sibling bullets or other references.
    const routingLine = /^- 主线程接到页面或交互出稿[^\r\n]*默认先读 `~\/\.agents\/skills\/(?:my-design-pair|ryan-design)\/SKILL\.md`[^\r\n]*/gm
    const matches = [...original.matchAll(routingLine)]
    if (matches.length > 1) throw new Error(`Multiple existing design routes in ${file}`)
    if (matches.length === 1) {
      const { 0: line, index } = matches[0]
      const route = line.replace('默认先读 `~/.agents/skills/my-design-pair/SKILL.md`', '默认先读 `' + skill + '`')
      updated = original.slice(0, index) + route + original.slice(index + line.length)
    } else {
      const gap = !original || original.endsWith(eol + eol) ? '' : original.endsWith(eol) ? eol : eol + eol
      updated = original + gap + [begin, '## 产品 UI 设计稿', '', rule, end, ''].join(eol)
    }
  }
  return () => {
    if (updated === original) return
    fs.mkdirSync(path.dirname(file), { recursive: true })
    replace(file, staged => {
      const latest = stat(file)
      if (latest?.ino !== entry?.ino || (latest && fs.readFileSync(file, 'utf8') !== original)) {
        throw new Error(`${file} changed during setup. Retry to apply routing to the new contents.`)
      }
      fs.writeFileSync(staged, updated, { mode: entry ? entry.mode & 0o777 : 0o644 })
      if (entry) fs.chmodSync(staged, entry.mode & 0o777)
    })
    console.log(`Configured design routing in ${file}`)
  }
}

function executable(command) {
  for (const segment of (env.PATH || '').split(path.delimiter)) {
    const file = path.resolve(segment || '.', command)
    if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) continue
    try {
      fs.accessSync(file, fs.constants.X_OK)
    } catch {
      continue
    }
    return file
  }
  throw new Error(`Could not find ${command} on PATH`)
}

function prepareLaunchAgent() {
  if (process.platform !== 'darwin') throw new Error('--launchd requires macOS')
  const plist = path.join(home, 'Library/LaunchAgents', label + '.plist')
  const entry = stat(plist)
  const old = entry?.isFile() ? fs.readFileSync(plist, 'utf8') : ''
  const marker = '<!-- Managed by ryan-design bootstrap -->'
  if (entry && !old.includes(marker)) throw new Error(`Unmanaged entry at ${plist}`)
  const xml = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const bin = [process.execPath, executable('npm'), executable('git'), executable('python3')].map(file => path.dirname(file))
  const searchPath = [...new Set([...bin, '/usr/bin', '/bin', '/usr/sbin', '/sbin'])].join(':')
  const domain = `gui/${process.getuid()}`
  const service = `${domain}/${label}`
  const config = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
${marker}
<plist version="1.0"><dict>
  <key>Label</key><string>${label}</string>
  <key>ProgramArguments</key><array>
    <string>${xml(path.join(current, 'scripts/bootstrap'))}</string>
    <string>update</string>
  </array>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>${xml(searchPath)}</string>
    <key>XDG_STATE_HOME</key><string>${xml(path.dirname(state))}</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>StartCalendarInterval</key><dict>
    <key>Hour</key><integer>10</integer>
    <key>Minute</key><integer>0</integer>
  </dict>
  <key>StandardOutPath</key><string>${xml(path.join(state, 'update.log'))}</string>
  <key>StandardErrorPath</key><string>${xml(path.join(state, 'update.log'))}</string>
</dict></plist>
`
  const loaded = () => spawnSync('/bin/launchctl', ['print', service], { stdio: 'ignore' }).status === 0
  if (!entry && loaded()) throw new Error(`Unmanaged launchd service ${service}`)
  return () => {
    if (old !== config) {
      fs.mkdirSync(path.dirname(plist), { recursive: true })
      replace(plist, staged => {
        fs.writeFileSync(staged, config, { mode: 0o644 })
        run('/usr/bin/plutil', ['-lint', staged])
        if (loaded()) run('/bin/launchctl', ['bootout', service])
      })
    }
    if (!loaded()) run('/bin/launchctl', ['bootstrap', domain, plist])
    console.log(`Enabled ${label} for login and daily at 10:00 local time`)
  }
}

function sync(origin) {
  const managedTarget = /^revisions\/(?:[0-9a-f]{40}|[0-9a-f]{64})-[^/]+$/
  const active = checkLink(current, target => managedTarget.test(target))
  const mirrorEntry = stat(mirror)
  if (!mirrorEntry) {
    if (!origin) throw new Error('Run bootstrap install before update')
    replace(mirror, staged => {
      run('git', ['init', '--bare', '--quiet', '--template=', staged])
      run('git', ['--git-dir', staged, 'config', '--local', 'remote.origin.url', origin])
    })
  } else if (!mirrorEntry.isDirectory()) {
    throw new Error(`Unmanaged entry at ${mirror}`)
  }
  const git = (args, capture = false) => run('git', ['--git-dir', mirror, ...args], { capture })
  if (git(['rev-parse', '--is-bare-repository'], true) !== 'true') {
    throw new Error(`Expected the bootstrap's bare Git repository at ${mirror}`)
  }
  const savedOrigin = git(['config', '--local', '--get', 'remote.origin.url'], true)
  if (origin && origin !== savedOrigin) throw new Error('This installation already follows another origin')
  git(['fetch', '--no-tags', '--depth=1', '--', savedOrigin, 'refs/heads/main'])
  const revision = git(['rev-parse', '--verify', 'FETCH_HEAD^{commit}'], true)
  if (active && fs.readlinkSync(current).startsWith(`revisions/${revision}-`)) {
    try {
      verifyRevision(current)
      console.log(`Already up to date at ${revision}`)
      return
    } catch {
      console.log(`Rebuilding incomplete revision ${revision}`)
    }
  }
  fs.mkdirSync(revisions, { recursive: true, mode: 0o700 })
  if (!stat(revisions).isDirectory()) throw new Error(`Unmanaged entry at ${revisions}`)
  const build = fs.mkdtempSync(path.join(revisions, revision + '-'))
  try {
    const archive = path.join(build, '.source.tar')
    git(['archive', '--format=tar', '--output=' + archive, revision, 'ryan-design/'])
    run('tar', ['-xf', archive, '--strip-components', '1', '-C', build])
    fs.unlinkSync(archive)
    run('npm', ['ci', '--ignore-scripts', '--include=dev'], { cwd: build })
    run(path.join(build, 'node_modules/.bin/skills'), ['sync', '--frozen-lockfile', '-a', 'codex', '-y'], { cwd: build })
    verifyRevision(build)
    replace(current, staged => fs.symlinkSync(path.relative(state, build), staged))
  } catch (error) {
    fs.rmSync(build, { recursive: true, force: true })
    throw error
  }
  console.log(`Activated ryan-design revision ${revision}`)
}

function main([command, ...options]) {
  if (command === '--help' || command === '-h') {
    console.log(usage)
    return
  }
  if (command !== 'install' && (command !== 'update' || options.length)) throw new Error(usage)
  let origin = originDefault
  let agents = path.join(process.env.CODEX_HOME || path.join(home, '.codex'), 'AGENTS.md')
  let launchd = false
  for (let index = 0; index < options.length; index++) {
    const option = options[index]
    if (option === '--launchd') {
      launchd = true
    } else if ((option === '--agents-file' || option === '--origin') && options[index + 1] && !options[index + 1].startsWith('--')) {
      const value = options[++index]
      if (option === '--origin') origin = fs.realpathSync(value)
      else agents = value
    } else {
      throw new Error(usage)
    }
  }

  // Git commands must stay outside the authoring checkout even when invoked from a hook.
  for (const key of run('git', ['rev-parse', '--local-env-vars'], { capture: true }).split('\n')) delete env[key]
  fs.mkdirSync(state, { recursive: true, mode: 0o700 })
  const stateEntry = stat(state)
  if (!stateEntry.isDirectory() || stateEntry.uid !== process.getuid()) {
    throw new Error(`Expected a user-owned state directory at ${state}`)
  }
  if (command === 'update') {
    sync()
    return
  }
  checkLink(skillLink, target => path.resolve(path.dirname(skillLink), target) === current)
  const route = prepareRoute(agents)
  const schedule = launchd ? prepareLaunchAgent() : null
  sync(origin)
  fs.mkdirSync(path.dirname(skillLink), { recursive: true })
  if (!checkLink(skillLink, target => path.resolve(path.dirname(skillLink), target) === current)) {
    fs.symlinkSync(current, skillLink)
  }
  route()
  schedule?.()
}

try {
  main(process.argv.slice(2))
} catch (error) {
  console.error(`ryan-design: ${error.message}`)
  process.exitCode = 1
}
