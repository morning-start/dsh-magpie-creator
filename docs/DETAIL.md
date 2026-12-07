# Magpie mode

**Magpie** is an agent preset for building magpie plugins. It is a copy of DSH's
Creator mode (the `cordis` preset) plus this bundle's tools and skills, so a
task can inspect the running Harness *and* drive the magpie CLI, a sandbox and
the seven plugin templates.

It patches no shipped preset. The bundle inserts a new row, so Standard, PTC,
Minimal and Creator compose exactly as they did; removing the bundle removes the
row and the mode with it.

## What magpie is

[magpie](https://usemagpie.ai) puts every model a user has — subscriptions,
coding plans, API keys, local models — behind one local gateway and points their
coding agents at it. It runs OpenCode's provider plugins, so a plugin written
for OpenCode works unchanged, and it also runs pi packages that register a
provider.

Its config folder is `~/.config/magpie` (`$XDG_CONFIG_HOME/magpie` when set) and
holds `plugins.json`, `plugins/`, `plugin-auth.json`, `plugins-providers.json`,
`providers.json`, `usage.jsonl` and `settings.json`. Everything a plugin can
change lives there.

## The seven plugin kinds

| Kind | Declared by | Runs in | May |
|---|---|---|---|
| provider | `main` / `exports` | Bun plugin host | network, timers, npm deps, `$` |
| gateway middleware | `magpie.middleware` | moejs in magpie | one file, relative imports, `console.log` |
| routing | `magpie.gateway` + `strategies` | moejs | 20 ms per call |
| tools | `magpie.tools` or a `tool` hook | Bun plugin host | 55 s per call |
| page | `magpie.page` | sandboxed iframe | no network, no inline script |
| agent | `magpie.agent` | moejs | 1 s to load, 1 s to `connect` |
| async hooks | `magpie.hooks` | Bun plugin host | 1 s default, `gatewayTimeoutMs` |

A package may be several kinds at once. A page with a host part is still a page:
`main` alone does not make a provider, which is why `kindsOf` reads the package
name and the module's own hooks before calling it one.

## The tools

| Tool | Read-only? | What it answers |
|---|---|---|
| `magpie_doctor` | yes | where magpie is, its version, whether a gateway serves, the config folder, whether Bun is downloaded, which plugins are installed |
| `magpie_plugin_new` | writes a new folder | scaffolds a package of one kind, then checks it |
| `magpie_plugin_check` | yes | what magpie would refuse to load, and what it would silently do differently; `load: true` also imports the package and calls its plugin functions with a stand-in client |
| `magpie_sandbox` | touches only its own folder | a magpie with its own HOME, config and port |
| `magpie_templates` | yes | the templates, and the runtime each one runs in |
| `magpie_registry_entry` | yes | the `registry.json` entry a package should carry, checked against magpie's own reader |

`magpie_plugin_new` and `scripts/new-plugin.mjs` call the same engine
(`lib/scaffold.mjs`), so both produce the same bytes.

## What the checker knows

`lib/check.mjs` encodes what magpie's documentation says and what its loader
actually does. Each finding is a `fail` (magpie refuses to load, or would
silently do the wrong thing) or a `warn` (it loads, but the author almost
certainly meant something else).

**Manifest**: name is a lowercase npm name; version is semver; the package
declares a kind; a provider has an entry in magpie's own lookup order
(`exports["./server"]`, `main`, `exports["."]`, then `index.ts/tsx/js/mjs/cjs`).

**Provider exports**: magpie calls *every* exported function as a plugin, so a
helper export (`export function signRequest`) makes the package fail to load.
Helpers belong on `export const _internal = { … }`, which the community plugins
already do.

**moejs modules** (middleware, routing, agent): no bare-package imports, no
`require`, no timers, no `fetch`, no `process`, no `Buffer`, no `node:` imports.
A middleware must export at least one of `onRequest`, `onEvent`, `onResponse`,
`onProvider`, `onAccount`, `onUsage`.

**Pages**: `_magpie/bridge.js` must be loaded; no inline `<script>`; every
`src`/`href` must resolve inside the package; `magpie.permissions` may only name
`usage:summary` and `providers:list`; a panel may not fix `html`/`body` height.

**Agents**: `id` uses lower-case letters, digits, `.`, `_` and `-`; it may not
be one of magpie's own agents; `library.mcp` requires `mcpFormat`, and that
format must be one magpie knows.

**Package names**: every plugin package is `@author/name` — a lowercase npm
scope, then a lowercase name (`@acme/calc`, `@morning-start/opencode-acme-auth`).
A bare name is a `fail` (`name-scope`): it says nothing about whose package it
is, and once published it cannot gain a scope without breaking every
`magpie plugin add` that named it. The kind is **not** in the name — magpie
reads it from the `magpie` field and the files — so `@acme/toolkit` can be a
page and `@acme/guard` a middleware. A DSH bundle is not a magpie plugin and
is exempt.

**Community conventions**: the `magpie-community/plugins` repository groups
its packages by kind, so there a package *is* named `<kind>-<name>`
(`tools-calc`, `middleware-reserve`), and carries the `magpie` keyword. A
provider package needs `opencode` and one of `auth`/`plugin`/`provider` in its
keywords, or magpie's Plugins search (which asks npm for `<query> opencode`)
cannot find it. That grouping is the community repository's rule, not a rule
every package follows.

**Cases**: a middleware's `cases.json` and a routing's `strategies.json` are
checked against the shapes the community repository's harness runs, so a package
that moves there keeps its tests.

**Routing strategies**: `strategies` must be **nested groups**
(`{ group: { name: fn } }`) — magpie takes routing names from the groups only, so
the flat `export const strategies = { "fewest-tokens": (pool, seats) => … }` that
the docs' own example shows lists nothing, and the checker fails it. A group name
becomes `<plugin short name>/<group name>`, so a group named after the plugin is
warned as shadowing another plugin of that name.

**An agent's `launch`**: `launch.env` values are exactly `{key}`, `{url}` or
`{v1}` (one path segment may follow the address), and `launch.args` values are
exactly `{config}`; anything else fails. A value with no placeholder at all is a
warning, because it is written into the user's shell as-is. `config`,
`startup.config` and `base` must be `~`, `$VAR` or absolute — a relative path is a
warning, since magpie expands `~` and `$VAR`, not the plugin's folder.

**`magpie.privacyModels`**: `command` is a program on PATH, an absolute path, or a
slashed path inside the package; a package path that is not there fails, and
`args` must be a list of strings.

**Async hooks**: named exports only, and `export { request as onRequest }` is read
by the name after `as`, which is the name magpie calls. Assigning `model`,
`stream`, `tools` or `tool_choice` inside `onRequest` fails: magpie rolls those
back, counts the hook as failed, and this request never calls its `onResponse`.
A `fetch` without `ctx.signal` warns, and `ctx.report("…")` accepts only `ready`,
`empty`, `unbound`, `unauthorized`, `unavailable`, `invalid` and `skipped`.
Exporting `onResponse`/`onSignIn` without `onRequest` warns — it can only answer
after a request.

**An agent's `startup`**: it must give `config`, `model` and `keys`; without
`keys` magpie has nowhere to point the agent at its provider.

**moejs imports**: a moejs module imports only statically and relatively — a
bare package name, `require()`, a `node:` built-in and **any** `import(…)`
(including `import("./x.mjs")`) fail, and so does `import type` (moejs parses
JavaScript). A relative import is the one form it resolves, so every `./x` and
`../y` must name a file inside the package, trying `.mjs`/`.js`/`.ts`/`.mts`/index
in magpie's own order. Across the 65 community packages all 19 relative imports
resolve, so this rule has no false alarms.

**A middleware's `ctx.reject` and `{ skip: true }`**: written in the wrong hook,
magpie silently treats the hook as absent — the middleware still installs, still
shows in Settings, and never takes effect. `ctx.reject` only means something
before routing: `onRequest` and `onProvider` may reject, while `onEvent` and
`onResponse` (the request has gone), `onAccount` (use `{ skip: true }`) and
`onUsage` (an observer) fail. `{ skip: true }` is read by `onAccount` alone;
returned elsewhere it is just a new request body, so it fails. A `return body`
after the reject on the same path warns — the rejection is the answer — while a
guard clause returning before it is ordinary and not reported.

**`registry.json` `kind` with `providers`**: the two together are an error. A
provider's entry writes `providers` and no `kind`; every other kind writes `kind`
and no `providers`. The page groups by `kind`, so both at once lands the card in
a group where nobody reads the ids.

**What it does not check yet** — rules magpie's docs state that have no rule
here, so "all clear" does not mean these:

- **Hook return shapes**: what a hook may not change is checked; whether the body
  it returns is well-formed is not (`undefined` keeps the request, but `null`, a
  string or a partial object cannot be judged statically).
- **Pages**: permissions are limited to `usage:summary` and `providers:list`;
  `magpie.openPlugin`'s 1.5 s rate limit is not checked.
- **Panels**: `slot` must be one of four and at most eight panels exist; the
  2400 px `<html>` ceiling is only approximated by "no fixed height".

The checker is deliberately conservative: run against all 65 packages in the
community repository it reports 22 findings. `reserve`'s `strategies` is flat, so
magpie lists none of its routings — by the documentation that is a real problem.
The other 21 are the pre-existing `keywords` / `community-name` / `page-form` /
`permissions` warnings; the new rules added no false alarms. The eight real hook
packages (aelios, agent-office, mail-watch, notify, nowledge-mem, powercontext,
respire-memory) stay clean — every one passes `ctx.signal` and uses a valid
`ctx.report` code.

> Note: `reserve` matches the shape of the docs' own example. If magpie's loader
> does accept the flat form, that rule should be a `warn` instead — failing it
> rests on the doc's "every `strategies[name]` is a routing named
> `<plugin>/<name>`" being about nested groups.: run against all 65 packages in the
community repository it reports one finding, and that one is a real bug
(`agent-console` references a `session.js` that is not in the package).

### Loading it, not just reading it

`--load` (and `magpie_plugin_check { load: true }`) does what the community
repository's `scripts/check.mjs` does: it imports the entry the way magpie's
Bun host does, calls every exported function with a stand-in client, and checks
the shape of the hooks that come back. That catches what a static read cannot —
a missing `auth.loader`, a tool without an `execute`, a `config` hook that
gives the provider no models, an entry that throws on import.

Only a **provider** package has hooks to check. Middleware, routings, pages,
agents and async hooks are modules magpie loads differently, and a page's
`{ id, server }` default export is its host part, not a plugin. Checking them
as providers is how the first version of this produced thirty false alarms
against real packages.

**A routing is now really run.** `--load` imports a package's
`magpie.gateway` module and calls every strategy with three stand-in seats (an
account, an API key, one resting), on magpie's own 20 ms deadline. That covers
what a static read cannot: whether the value is a function (or an object with
`order`), whether it throws or hangs, and whether it returns a permutation of
the seat indexes. Returning `undefined`, a string, `[0]`, or nothing within
20 ms all fail — magpie falls back to the listed order **silently**, so the
strategy looks installed while never taking effect. `onUsage` is called once
(250 ms) and a throw is reported too.

Because this executes code, `--load` no longer requires the static check to be
clean first: the two answer different questions, and a package with a flat
`strategies` is exactly one worth seeing run.

## The registry list

`registry.json` — the list magpie's Plugins page suggests — is read into typed
fields *as a whole*, so one value of the wrong type (a string for `providers`,
`"true"` for `community`) loses **every** listing, not just its own. `lib/registry.mjs`
holds magpie's reader's rules, and `magpie_registry_entry` builds an entry that
passes them.

| Field | Rule |
|---|---|
| `package` | an npm package name, at most 214 characters |
| `name` | the card's name |
| `providers` | a provider's entry: the ids it signs in to |
| `kind` | every other kind: `middleware`, `hooks`, `agent`, `tools`, `page` |
| `community` | a boolean; community packages write `true` |
| `icon` | an `https://` or `data:image/` URI, or a bundled icon's name |
| `summary` | `{ "en": …, "zh": … }`, both languages required |

A package published from its own repository leaves `community` out: it is then
not in those groups, the search finds it by name, summary or publisher, and its
card shows its npm publisher instead of the community badge.

## Acceptance: letting magpie answer

The static checks and `--load` both answer questions about the **source**. One
question neither can answer is whether **magpie, once the package is installed,
will actually call it.**

`magpie_plugin_accept` (`node scripts/accept-plugin.mjs <dir>`) does exactly
that: the static checks, then `magpie plugin add` in a sandbox of its own, then
`magpie plugin --json`. For a middleware or routing the answer is magpie's own —
it reports the hooks it will call:

```
✓ the package: no load-blocking finding
✓ a sandbox: …\sandboxes\accept, its own HOME and port 3599
✓ the install: magpie plugin add took the folder
✓ the load: magpie lists 1 plugin entry
✓ the hooks: magpie will call onRequest, onEvent, onResponse
```

A load failure is also magpie's words, not a guess: the reason in `plugin --json`
is passed through unchanged — `SyntaxError: Unexpected identifier 'is'`, or
`exports none of onRequest, onAccount, onProvider, onEvent, onResponse, strategies
and onUsage`.

**What it cannot prove** the report states itself: a sandbox has no provider
credentials, so it can show neither that a vendor's sign-in works nor that a
middleware changes a real request. What it does show — that the package
installs, loads, and that magpie knows its hooks — was answered by nothing else.

## The privacy scan

What is published cannot be recalled: once a package is on npm and a repository
is public, deleting it only changes the future — copies already exist. So
`scripts/check-privacy.mjs` runs before **every** commit and before a release,
looking for the author's own things in what would ship.

By default it scans only what `package.json`'s `files` actually publishes
(`--all` scans the whole tree). The rules are deliberately narrow:

| Rule | Level | Catches |
|---|---|---|
| `credential` | `fail` | `sk-`, `ghp_`, `AKIA`, `xox*`, `-----BEGIN … PRIVATE KEY-----` |
| `home-path` | `fail` | a real `C:\Users\<name>\`, `/Users/<name>/`, `/home/<name>/` |
| `author-email` | `warn` | one of the repository's own committer addresses in a shipped file |

**Not reported**: `~/.config/magpie`, `C:\Program Files`, a `<you>`
placeholder, or anybody else's address. In documentation and templates those are
descriptions, not personal data.

A finding's text is masked in the report (`C:\…s\work`, `sk-…AA`), so the scan
cannot become the leak.

Author addresses come from `git log`'s `%ae`/`%ce`, so a different machine or a
new address needs no configuration; `--author <email>` or
`MAGPIE_AUTHOR_EMAILS` overrides it.

It is wired in twice — into `check-project` (so the `npm test` path runs it) and
into `release` (before publishing, where a `fail` joins the problem list) — and
the GitHub Actions `check` workflow runs it with `--all` on every push and PR.

## The sandbox

`magpie_sandbox` is the only honest way to prove a plugin installs. It points
`HOME`, `USERPROFILE`, `XDG_CONFIG_HOME`, `XDG_CACHE_HOME` and
`XDG_STATE_HOME` at a throwaway folder and gives the gateway its own port, so
the sandbox has no plugins, no sign-ins, no providers and no usage. State lives
in `<sandbox>/sandbox.json`, so a sandbox survives between runs.

The child process gets **exactly** that environment, not the caller's: the
community repository's `scripts/try.sh` runs magpie under `env -i` for the same
reason — a variable inherited from the shell can point magpie back at the real
home. Only PATH (and on Windows SystemRoot and the temp variables) are kept.
On Windows magpie takes its home from `USERPROFILE`, so both are set; with only
`HOME` it stops before doing anything.

`magpie plugin` inside the sandbox prints what magpie really loaded — the
provider's models, the middleware's hooks, the tools' names, the page's
permissions, the routings' names. That line is the evidence; anything else is a
guess.

## Publishing

A scaffolded package is a starting point. Getting it listed has four separate
paths, and magpie's rules differ for each:

- **npm**: `magpie plugin add opencode-acme-auth`, `…@0.2.0`,
  `github:owner/repo[#ref]`, `git+https://…`, `owner/repo`, or a folder path
  (loaded in place, nothing installed). Bun installs it with **no install
  scripts**, so a package whose dependencies build in `postinstall` cannot work.
  It comes from the user's configured registry (`~/.npmrc` `registry=`,
  `~/.bunfig.toml` `install.registry`, `NPM_CONFIG_REGISTRY` /
  `BUN_CONFIG_REGISTRY`); `magpie plugin registry <url>` changes it, `default`
  restores it.
- **Links**: `magpie://plugin?name=opencode-acme-auth` opens magpie on the
  package's detail page (README, publisher, Install for the user to press). The
  link installs nothing and accepts npm names only — no version, path, git or URL.
- **Search**: the page asks npm for `<query> opencode`, so keywords must read
  `["opencode", "opencode-plugin", "<vendor>"]`; it also asks for
  `keywords:pi-package <query>` to find pi packages.
- **GitHub**: a repository shows up under Plugins → Discover → unofficial only
  with the `magpie-plugin` topic, and `package.json` at the repository root. If
  it is on npm with `repository` pointing here it installs from npm; otherwise it
  installs **the repository's current code**, so everything it loads must be
  committed — a repository that builds `dist` at publish time will not appear.
  Forks, archived repositories and `magpie-community`'s own are excluded.
  `magpie.name` (one line, ≤80 bytes) and `magpie.summary` (`{en, zh}`, ≤300
  bytes each) replace the repo name and description, and the card marks them as
  the package's own words.
- **Community**: `magpie-community/plugins`, `packages/<name>`, named
  `@magpie-community/opencode-<name>-auth` / `middleware-<name>` /
  `tools-<name>` / `page-<name>` / `agent-<name>`, no runtime dependencies
  unless truly needed; a version bump on `main` publishes, and every magpie
  updates those packages automatically.
- **The list**: `registry.json` is fetched at most every six hours with a
  bundled fallback; `MAGPIE_PLUGIN_MARKET=<url>` swaps the list so an entry can
  be **tested**, and `off` keeps only the bundled copy.

`scripts/release.mjs` automates the checks before these steps. A package this
toolkit scaffolds ships `.github/workflows/publish.yml`, so the npm step is a
tag: bump `version`, commit, `git tag v<version>`, `git push --follow-tags`. The
workflow checks the tag against the manifest, runs `bun test`, publishes with
provenance, and opens a GitHub release. For a package without it, publishing to
npm, adding the topic, and opening the `registry.json` PR remain the user's own
clicks.

## What loads where

The patch has exactly one row: `preset-magpie`. There is no Host-level row, and
that is deliberate.

A Host-level row is activated in every mode. This bundle is for Magpie mode
only, so a Host row would put a row into the Host of standard, PTC and minimal
too — even though the row registered nothing, it should not have been there. It
was removed. The bundle is still recognised as installed through
`dsh.bundle.patch` in `package.json`; that field, not a patch row, is what the
Plugin Manager reads.

Everything this package ships is mounted inside `preset-magpie`:

| Row | Mounts |
|---|---|
| `magpie-tools` | `@morning-start/dsh-magpie-creator` — the seven tools, from `index.js` |
| `magpie-skills` | this package's `skills/`, through a second skill-filesystem provider |

`index.js` is the single entry: `exports["."]` and `exports["./tools"]` both
point at it, so `@morning-start/dsh-magpie-creator/tools` still resolves for
anyone importing it that way.

`scripts/check-patch.mjs` asserts the absence rather than merely not checking
for it: a Host-level row fails the check, so nobody adds one back by accident.

Verified in an isolated profile with its own `DSH_HOME`: the bundle installs,
`preset-magpie` composes, and after excluding the bundle's own separator
comment, no line outside `preset-magpie` names this package.

## The preset copy

`cordis.patch.yml` restates the whole Creator-mode plugin list, because patches
never deep-merge and a preset's `plugins` array is replaced rather than
extended. That copy is at DSH 0.2.2-rc.5. `scripts/check-patch.mjs` compares it
against the installed `@deepseek-ai/dsh-web-app/presets/cordis.patch.yml` and
fails when DSH has rows the copy lacks — otherwise Magpie mode would silently
lose them on upgrade.

Desktop keeps DSH inside `app.asar`, which a plain `node` cannot read. Copy the
file out and pass `--upstream`, or set `DSH_WEB_APP_DIR`.

### A preset that mounts is not a preset that works

The first version of this bundle declared its tools plugin without Cordis's
service injection:

```js
export function apply(ctx) { ctx.tools.register(…) }   // ✗ ctx.tools is undefined
```

The composition was correct — `dsh --profile … --dump-config` showed the row —
and the server started without an error. But the preset's own audit reported
`magpie-tools (dsh-magpie-creator/tools): cannot get property "tools" without
inject`, so `agentPresets/list` returned the preset with `broken` set, and the
mode picker (which offers only healthy presets) silently left it out. The mode
looked absent while every static check passed.

The fix is two exports:

```js
export const name = 'magpie-tools'
export const inject = ['tools']
export function apply(ctx) { ctx.tools.register(…) }
```

`test/tools.test.mjs` asserts both, so the same mistake fails the suite instead
of disappearing into a picker. Both live in the package's `index.js`, which is
now the single entry (there used to be a separate `tools/index.js` next to a
placeholder Host row; both are gone — see "What loads where" below).

**To check a preset really works**, read `agentPresets/list` and require no
`broken` on the row — not the composed config, which cannot see activation:

```js
await fetch('api/agentPresets/list', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ type: 'client-request', rpcId: crypto.randomUUID(), method: 'agentPresets/list', payload: { args: {} } }),
})
// { presets: [ … { id: 'magpie', name: 'Magpie mode', order: 5 } ] }   ← no `broken`
```

## Verified

| What | How | Result |
|---|---|---|
| the bundle installs and composes | `dsh_plugin_release` `rehearse` in a sandbox | installed, composed |
| Magpie mode is registered and healthy | `agentPresets/list` on the sandbox | `magpie`, no `broken` |
| the mode is selectable | the new-session picker in the sandbox | "Magpie mode" listed |
| all 5 tools register | `test/tools.test.mjs` against a mock context | 15 tests pass |
| every template kind checks clean | `test/scaffold.test.mjs` | 7 kinds, 0 fail 0 warn |
| the checker agrees with real packages | run against all 65 community packages | 1 finding, a real bug |
| the shipped block matches DSH | `scripts/check-patch.mjs --upstream` | 32 rows, identical |

## Capabilities

The bundle check reports one `security:capabilities` warning, and it is
accurate: this bundle runs commands (it spawns the magpie CLI from
`lib/magpie.mjs`), reads the environment (`MAGPIE`, `PATH`, `XDG_*`, `HOME`),
writes files (`lib/scaffold.mjs` writes a new package, `lib/sandbox.mjs` writes
sandbox state) and, through a template only, opens network connections.

It does not install into the user's magpie (the user presses Install, or runs
`magpie plugin add` themselves), sign in, edit the profile's `package.json`, or
send telemetry. The report attributes "runs commands" to `lib/check.mjs`
because that file calls `RegExp.exec()`; that specific attribution is a
heuristic false positive, though the overall claim holds.

## Known limitations

- The sandbox has no model credentials: a page has to be looked at by the user
  in `magpie web`, and a real request needs a real provider.
- The checks are static. They cannot prove a vendor's sign-in works.
- `magpie_sandbox` shells out to the user's magpie; without magpie installed it
  can only report that.
- The tools are visible in Magpie mode only. To mount them in another preset,
  edit `preset-magpie`'s `plugins` list in `cordis.patch.yml`.
