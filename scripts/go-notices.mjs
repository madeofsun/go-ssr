import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const go = (...args) => execFileSync('go', args, { encoding: 'utf8' }).trim()
const groups = new Map()

const include = (name, dir) => {
  const files = readdirSync(dir)
    .filter(file => /^(license|licence|copying|notice)(\..*)?$/i.test(file))
    .sort()
  if (!files.some(file => !/^notice/i.test(file))) throw new Error('Missing license for ' + name)

  for (const file of files) {
    const text = readFileSync(join(dir, file), 'utf8').trim()
    if (!text) throw new Error('Empty notice for ' + name)
    const names = groups.get(text) ?? []
    names.push(name)
    groups.set(text, names)
  }
}

// One inventory for all three binaries, including indirect module requirements.
include('go-ssr', '.')
for (const entry of readdirSync('go-forks', { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => entry.name)
  .sort()) {
  include('go-forks/' + entry, join('go-forks', entry))
}
include('Go runtime and standard library', go('env', 'GOROOT'))

const modules = JSON.parse(go('mod', 'edit', '-json'))
  .Require.map(mod => mod.Path)
  .sort()
for (const name of modules) {
  const mod = JSON.parse(go('list', '-m', '-json', name))
  if (!mod.Dir) throw new Error('Run go mod download to fetch ' + name)
  include(name + '@' + mod.Version, mod.Dir)
}

const output = 'internal/notices/NOTICES.txt'
const heading = 'go-ssr example binaries — licenses and notices\n\n'
const source = heading + [...groups].map(([text, names]) => names.join('\n') + '\n\n' + text + '\n').join('\n\n')
if (process.argv.includes('--check')) {
  if (readFileSync(output, 'utf8') !== source) {
    throw new Error('Go notices changed. Run npm run generate:notices and review the diff.')
  }
} else {
  writeFileSync(output, source)
}
