#!/usr/bin/env node
// Prepare a magpie plugin package for release.
//
//   node scripts/release.mjs <plugin dir> [--summary-zh <line>]   report (default)
//   node scripts/release.mjs version <plugin dir> [patch|minor|major|<x.y.z>]
//   node scripts/release.mjs pack <plugin dir> [--out <dir>]
//
// The bare form checks the package and prints what a release needs: the version,
// the files npm ships, a registry.json entry that passes magpie's own reader, and
// the commands. Writes nothing.
//
// `version` is the only subcommand that writes, and it only touches the one field
// it names: bumping the version is a decision, so it is deliberately separate
// from the report. It does not commit or tag -- that stays the author's call,
// and the tag is what publishes.
//
// `pack` runs `npm pack` and lists what actually landed in the tarball, which is
// the only proof that `files` ships what the README claims.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { checkPackage, isDshBundle, summarize } from '../lib/check.mjs'
import { registryEntry, registryProblems } from '../lib/registry.mjs'
import { scanPrivacy } from '../lib/privacy.mjs'

const argv = process.argv.slice(2)
const SUBCOMMANDS = new Set(['version', 'pack'])
const subcommand = SUBCOMMANDS.has(argv[0]) ? argv.shift() : undefined
const dir = resolve(argv.find((arg) => !arg.startsWith('--')) ?? '.')
const zhIndex = argv.indexOf('--summary-zh')
const summaryZh = zhIndex >= 0 ? argv[zhIndex + 1] : (process.env.MAGPIE_SUMMARY_ZH ?? '')

const readPkg = (root) => JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const writePkg = (root, pkg) => writeFileSync(join(root, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`)

/** A version is either an explicit x.y.z or one of the three bump words. */
function nextVersion(current, part) {
  if (part === undefined) return undefined
  if (/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(part)) return part
  const bump = /^(patch|minor|major)$/.exec(part)
  if (bump === null) return undefined
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(current)
  if (match === null) return undefined
  const [major, minor, patch] = match.slice(1).map(Number)
  if (bump[1] === 'major') return `${major + 1}.0.0`
  if (bump[1] === 'minor') return `${major}.${minor + 1}.0`
  return `${major}.${minor}.${patch + 1}`
}

if (subcommand === 'version') {
  if (!existsSync(join(dir, 'package.json'))) {
    console.error(`${dir} has no package.json`)
    process.exit(1)
  }
  const pkg = readPkg(dir)
  const part = argv.find((arg) => !arg.startsWith('--') && arg !== dir && resolve(arg) !== dir)
  const next = nextVersion(pkg.version, part)
  if (next === undefined) {
    console.error(`usage: node scripts/release.mjs version <dir> [patch|minor|major|x.y.z]`)
    console.error(`  current version is ${pkg.version}`)
    process.exit(1)
  }
  pkg.version = next
  writePkg(dir, pkg)
  console.log(`${pkg.name}: ${next}`)
  console.log('')
  console.log('next:')
  console.log(`  git add package.json && git commit -m "chore(release): ${next}"`)
  console.log(`  git tag v${next} && git push origin HEAD && git push origin v${next}`)
  console.log('  (the tag is what publishes; nothing else to run)')
  process.exit(0)
}

if (subcommand === 'pack') {
  const outIndex = argv.indexOf('--out')
  const outDir = outIndex >= 0 ? resolve(argv[outIndex + 1]) : join(dir, 'tmp', 'release')
  mkdirSync(outDir, { recursive: true })
  // `--json` so the file list comes from npm, not from reading `files` again:
  // the point of pack is to see what npm decided, not to repeat the declaration.
  const result = spawnSync('npm', ['pack', '--json', '--pack-destination', outDir], {
    cwd: dir, encoding: 'utf8', shell: process.platform === 'win32',
  })
  if (result.status !== 0) {
    console.error((result.stderr || result.stdout || 'npm pack failed').trim())
    process.exit(1)
  }
  let report
  try {
    const parsed = JSON.parse(result.stdout)
    // npm 11 keys the report by package name; older npm returns a one-element
    // array. Read both, so a version bump of npm cannot break the release path.
    report = Array.isArray(parsed) ? parsed[0] : Object.values(parsed)[0]
  } catch {
    console.error(`npm pack returned something unparsable:\n${result.stdout}`)
    process.exit(1)
  }
  if (!report || !Array.isArray(report.files)) {
    console.error(`npm pack reported no file list:\n${result.stdout.slice(0, 400)}`)
    process.exit(1)
  }
  const pkg = readPkg(dir)
  console.log(`${pkg.name}@${pkg.version}`)
  console.log(`${report.filename} — ${report.files.length} files, ${(report.size / 1024).toFixed(1)} KiB packed, ${(report.unpackedSize / 1024).toFixed(1)} KiB unpacked`)
  console.log('')
  console.log('shipped:')
  for (const file of report.files) console.log(`  ${file.path}`)
  // A tarball that ships nothing the entry needs is a release that cannot load.
  const entry = pkg.main ?? pkg.exports?.['.']
  const entryPath = typeof entry === 'string' ? entry.replace(/^\.\//, '') : undefined
  if (entryPath && !report.files.some((file) => file.path === entryPath)) {
    console.error('')
    console.error(`✗ ${entryPath} is the entry but is not in the tarball`)
    process.exit(1)
  }
  console.log('')
  console.log(`tarball: ${join(outDir, report.filename)}`)
  process.exit(0)
}

// A release is permanent, so what ships is scanned before anything else: a
// home path, an email or a token in a published package cannot be recalled.
const shippedRoots = Array.isArray(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).files)
  ? JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).files.map((entry) => entry.split('/')[0])
  : null
const privacy = scanPrivacy(dir, {
  authorEmails: process.env.MAGPIE_AUTHOR_EMAILS ? process.env.MAGPIE_AUTHOR_EMAILS.split(',') : [],
  include: shippedRoots ? (rel) => shippedRoots.some((first) => rel === first || rel.startsWith(`${first}/`)) || ['package.json', 'README.md', 'LICENSE'].includes(rel) : undefined,
})
for (const finding of privacy.findings) {
  console.log(`${finding.level === 'fail' ? '✗' : '!'} privacy ${finding.rule}: ${finding.file}:${finding.line} ${finding.message}`)
}

const report = checkPackage(dir)
const { fails, warns } = summarize(report)
const privacyFails = privacy.findings.filter((finding) => finding.level === 'fail').length

console.log(`${dir}`)
console.log(`kinds: ${report.kinds.join(', ') || '(none)'}`)
for (const finding of report.findings) {
  console.log(`${finding.level === 'fail' ? '✗' : '!'} ${finding.rule}: ${finding.message}`)
}
console.log(`${fails} fail, ${warns} warn`)
if (fails) {
  console.error('\nfix the fails before releasing')
  process.exit(1)
}

const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
const shipped = Array.isArray(pkg.files) ? pkg.files : ['(everything not ignored)']
// `files` holds npm's own patterns, not paths: `locale/*.json` and `docs` both
// mean "whatever is there". Summing only what statSync can open reported a
// pattern as a missing file, which is the one thing that list must never do.
function shippedSize(entry) {
  if (!entry.includes('*')) {
    try {
      const stat = statSync(join(dir, entry))
      if (!stat.isDirectory()) return stat.size
      let total = 0
      for (const name of readdirSync(join(dir, entry), { withFileTypes: true })) {
        total += name.isDirectory() ? shippedSize(`${entry}/${name.name}`) : statSync(join(dir, entry, name.name)).size
      }
      return total
    } catch {
      return null
    }
  }
  const slash = entry.lastIndexOf('/')
  const parent = slash < 0 ? '.' : entry.slice(0, slash)
  const suffix = entry.slice(entry.lastIndexOf('*') + 1)
  try {
    let total = 0
    for (const name of readdirSync(join(dir, parent), { withFileTypes: true })) {
      if (name.isDirectory() || !name.name.endsWith(suffix)) continue
      total += statSync(join(dir, parent, name.name)).size
    }
    return total
  } catch {
    return null
  }
}
let size = 0
for (const entry of shipped) {
  const bytes = shippedSize(entry)
  if (bytes === null) console.log(`! files lists ${entry}, which does not exist`)
  else size += bytes
}
console.log('')
console.log(`name:    ${pkg.name}`)
console.log(`version: ${pkg.version}`)
console.log(`files:   ${shipped.join(', ')}${size ? ` (${Math.round(size / 1024)} KiB)` : ''}`)

// A DSH bundle is not a magpie plugin: it belongs in no magpie registry, and
// the entry builder would hand it a `providers` field that means nothing.
if (isDshBundle(pkg)) {
  console.log('')
  console.log('this is a DSH bundle, not a magpie plugin: no registry.json entry, and')
  console.log('magpie has nothing to install. It is published to npm and installed with')
  console.log(`  dsh plugin add ${pkg.name}@${pkg.version}`)
  process.exit(0)
}

const entry = registryEntry(pkg, report.kinds, { summaryZh })
const problems = registryProblems(JSON.stringify({ version: 1, plugins: [entry] }))
if (privacyFails) problems.unshift(`${privacyFails} privacy finding(s): what ships cannot be recalled`)
console.log('')
console.log('registry.json entry:')
console.log(JSON.stringify(entry, null, 2))
if (problems.length) {
  console.log('')
  for (const problem of problems) console.log(`! ${problem}`)
  console.log('  (fill summary.zh and providers before opening a pull request)')
}

console.log('')
console.log('release:')
// A scaffolded package ships .github/workflows/publish.yml, so the tag is the
// whole release: the workflow checks the tag against package.json, tests, and
// publishes. Older packages without it still publish by hand.
const hasWorkflow = existsSync(join(dir, '.github', 'workflows', 'publish.yml'))
if (hasWorkflow) {
  console.log('  bump "version" in package.json, commit it, then:')
  console.log(`    git tag v${pkg.version} && git push --follow-tags`)
  console.log('  .github/workflows/publish.yml publishes that tag to npm with provenance')
  if (pkg.version === '0.1.0') {
    console.log('  (0.1.0 is the first version: publish it by hand with an NPM_TOKEN and add the trusted')
    console.log('   publisher first — a package that does not exist yet cannot have one)')
  }
  console.log('  tag the repository magpie-plugin so Discover → Unofficial lists it')
} else if (pkg.name.startsWith('@magpie-community/')) {
  console.log('  bump the version and push to main — publish.yml packs it onto the dist branch and publishes it to npm')
  console.log('  (a new package is listed in magpie as soon as the pull request is merged: it installs from dist, never waiting for npm)')
} else {
  console.log('  npm publish --access public')
  console.log('  tag the repository magpie-plugin so Discover → Unofficial lists it')
}
console.log(`  magpie plugin add ${pkg.name}@${pkg.version}`)
console.log('  magpie plugin update        # what a user runs to move to it')
