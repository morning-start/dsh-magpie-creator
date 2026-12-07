// Docs and code, held to the same facts.
//
// The documentation is the part of a plugin nobody executes, so it drifts
// silently: a tool gets renamed, a directory gets merged into another, and the
// README keeps describing the version that no longer exists. These tests read
// the README, the skills and the detail documents, and compare what they say
// against what the package actually ships.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = (rel) => readFileSync(join(root, rel), 'utf8')

const skillDirs = readdirSync(join(root, 'skills'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)

const docs = [
  'README.md',
  'AGENTS.md',
  'docs/DETAIL.md',
  'docs/DETAIL.zh.md',
  ...skillDirs.map((name) => `skills/${name}/SKILL.md`),
]

/** The tool names `index.js` registers. */
function registeredTools() {
  return new Set([...read('index.js').matchAll(/name: '(magpie_[a-z_]+)'/g)].map((match) => match[1]))
}

describe('the tools the docs name', () => {
  const known = registeredTools()

  test('index.js registers the seven tools', () => {
    assert.equal(known.size, 7, [...known].join(', '))
  })

  test('every magpie_* the docs mention is a real tool', () => {
    const unknown = []
    for (const file of docs) {
      for (const match of read(file).matchAll(/\b(magpie_[a-z_]+)\b/g)) {
        if (!known.has(match[1])) unknown.push(`${file}: ${match[1]}`)
      }
    }
    // A doc that names a tool the package does not register sends the reader
    // looking for something that will never answer.
    assert.deepEqual(unknown, [])
  })
})

describe('the skills and templates the README lists', () => {
  test('the README skill table matches skills/', () => {
    const documented = [...read('README.md').matchAll(/\|\s*`(magpie-plugin-[a-z-]+)`\s*\|/g)].map((match) => match[1])
    assert.deepEqual([...new Set(documented)].sort(), [...skillDirs].sort())
  })

  test('every skill folder has a SKILL.md whose name is the folder', () => {
    for (const name of skillDirs) {
      const text = read(`skills/${name}/SKILL.md`)
      assert.match(text, new RegExp(`^name: ${name}$`, 'm'), `${name} does not name itself`)
    }
  })

  test('the templates are the seven kinds, without the release folder', () => {
    const templates = readdirSync(join(root, 'templates'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== '_release')
      .map((entry) => entry.name)
      .sort()
    assert.deepEqual(templates, ['agent', 'hooks', 'middleware', 'page', 'provider', 'routing', 'tools'])
  })
})

describe('what the docs say about loading', () => {
  test('no document claims this bundle ships a Host-level row', () => {
    // The row was removed so the bundle loads in Magpie mode only. A doc that
    // still describes a Host row would send the reader to the wrong mental
    // model of the patch.
    for (const file of docs) {
      const text = read(file)
      assert.doesNotMatch(text, /Host 行[，,]\s*只占位/, `${file} still describes a placeholder Host row`)
      assert.doesNotMatch(text, /一条 Host 行/, `${file} still says the bundle has a Host row`)
    }
  })

  test('the patch has preset-magpie and nothing at Host level', () => {
    const patch = read('cordis.patch.yml')
    assert.match(patch, /^[ \t]*- id: preset-magpie[ \t]*$/m)
    assert.doesNotMatch(patch, /^[ \t]*- id: magpie-host[ \t]*$/m)
  })

  test('the tools mount is the package itself, not a /tools subpath', () => {
    const patch = read('cordis.patch.yml')
    assert.match(patch, /name: '@morning-start\/dsh-magpie-creator'/)
    assert.doesNotMatch(patch, /dsh-magpie-creator\/tools'/)
  })
})