// Generate the candidate from the declared source paths, including hidden skill directories.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const lockPath = join(root, 'skills-lock.json')
const previous = JSON.parse(readFileSync(lockPath, 'utf8'))
const temp = mkdtempSync(join(tmpdir(), 'ryan-design-lock-'))

try {
  copyFileSync(join(root, 'package.json'), join(temp, 'package.json'))
  execFileSync(join(root, 'node_modules/.bin/skills'), ['sync', '--no-frozen-lockfile', '-a', 'codex', '-y'], {
    cwd: temp,
    stdio: 'inherit',
  })
  const next = JSON.parse(readFileSync(join(temp, 'skills-lock.json'), 'utf8'))
  const expected = ['hallmark', 'impeccable']
  if (Object.keys(next.skills).sort().join(',') !== expected.join(',')) {
    throw new Error('Both declared design skills must resolve before refreshing the lock')
  }
  for (const name of expected) {
    const entry = next.skills[name]
    if (!/^[a-f0-9]{40}$/.test(entry.commit) || !/^[a-f0-9]{64}$/.test(entry.computedHash)) {
      throw new Error('Unpinned dependency: ' + name)
    }
    const old = previous.skills[name]
    // Avoid a release when only unrelated files in an upstream repository changed.
    if (old && ['source', 'sourceType', 'ref', 'skillPath', 'computedHash'].every(key => old[key] === entry[key])) {
      entry.commit = old.commit
    }
  }
  writeFileSync(lockPath, JSON.stringify(next, null, 2) + '\n')
} finally {
  rmSync(temp, { recursive: true, force: true })
}
