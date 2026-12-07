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

// `errors/` is where a pitfall goes instead of a commit message: the card answers
// "is this my problem" in seconds. That only works if every card carries the six
// fields, which is exactly what `checks.json`'s `errors-cards` rule enforces --
// so these tests guard the *directory*, not the rule engine.
describe('the errors/ cards', () => {
  const cardFiles = readdirSync(join(root, 'errors'))
    .filter((name) => name.endsWith('.md') && name !== 'README.md')

  const frontmatter = (text) => {
    const match = /^---\n([\s\S]*?)\n---/.exec(text)
    return match === null ? undefined : match[1]
  }
  const field = (front, key) => {
    const match = new RegExp(`^${key}:\\s*(.*)$`, 'm').exec(front)
    return match === null ? undefined : match[1].trim()
  }

  test('there is at least one card', () => {
    assert.ok(cardFiles.length > 0)
  })

  test("every card's id is its filename", () => {
    for (const name of cardFiles) {
      const front = frontmatter(read(`errors/${name}`))
      assert.ok(front !== undefined, `errors/${name} has no frontmatter`)
      assert.equal(field(front, 'id'), name.replace(/\.md$/, ''), `errors/${name}`)
    }
  })

  test('every card carries the six fields', () => {
    for (const name of cardFiles) {
      const front = frontmatter(read(`errors/${name}`))
      for (const key of ['name', 'cause', 'location', 'consequence', 'fix']) {
        const value = field(front, key)
        assert.ok(typeof value === 'string' && value.length > 0, `errors/${name} is missing "${key}"`)
      }
      assert.match(front, /^matches:\n(\s+- .+\n)+/m, `errors/${name} has no matches list`)
    }
  })

  // A `matches` entry is what makes a card findable from the text the system
  // actually printed. Chinese here means someone wrote a summary instead, and a
  // summary cannot be grepped for.
  test('matches quotes the system, not a description', () => {
    for (const name of cardFiles) {
      const front = frontmatter(read(`errors/${name}`))
      const block = /^matches:\n((?:\s+- .+\n)+)/m.exec(front)
      for (const line of block[1].split('\n').filter(Boolean)) {
        assert.doesNotMatch(line, /[\u3400-\u9fff]/, `errors/${name}: ${line.trim()} reads like a description`)
      }
    }
  })

  test('every card is reachable from the directory README', () => {
    const index = read('errors/README.md')
    for (const name of cardFiles) {
      assert.match(index, new RegExp(name.replace(/\./g, '\\.')), `errors/README.md does not list ${name}`)
    }
  })
})

// A command the docs print but the script cannot run is worse than no docs: the
// reader concludes their machine is broken. This happened once with
// `release.mjs version`, which was read as a directory name.
describe('the commands the docs print', () => {
  const commands = [
    ['README.md', 'scripts/release.mjs version'],
    ['AGENTS.md', 'scripts/release.mjs version'],
    ['skills/magpie-plugin-npm/SKILL.md', 'scripts/release.mjs version'],
    ['README.md', 'scripts/release.mjs pack'],
  ]

  test('release.mjs really has the subcommands the docs name', () => {
    const source = read('scripts/release.mjs')
    for (const [file, command] of commands) {
      assert.match(read(file), new RegExp(command.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `${file} should print ${command}`)
    }
    assert.match(source, /SUBCOMMANDS = new Set\(\['version', 'pack'\]\)/)
  })
})