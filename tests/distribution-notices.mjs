import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const read = file => readFileSync(file, 'utf8')
const project = read('LICENSE')
for (const pkg of ['compiler', 'compiler-vue', 'runtime', 'platform-vue']) {
  assert.equal(read(`packages/${pkg}/LICENSE`), project, pkg)
}

const inventory = read('internal/notices/NOTICES.txt')
for (const binary of ['dist/playground', 'dist/dashboard', 'dist/portfolio-service']) {
  const output = execFileSync(binary, ['-licenses'], { encoding: 'utf8', timeout: 5000 })
  assert.equal(output, inventory, binary)
  const metadata = JSON.parse(execFileSync('go', ['version', '-m', '-json', binary], { encoding: 'utf8' }))
  for (const dep of metadata.Deps ?? []) {
    const name = dep.Path + '@' + dep.Version
    assert.ok(output.includes(name + '\n'), 'Missing ' + name + ' in ' + binary)
  }
}

for (const app of ['dashboard', 'playground']) {
  const root = 'samples/' + app
  const notices = read(root + '/dist/client/__static/NOTICES.txt')
  const files = [
    '../../LICENSE',
    'node_modules/vue/LICENSE',
    'node_modules/pinia/LICENSE',
    'node_modules/vue-router/LICENSE',
  ]
  if (app === 'dashboard') {
    files.push(
      'node_modules/@pinia/colada/LICENSE',
      'node_modules/vuetify/LICENSE.md',
      'node_modules/lucide-static/LICENSE',
      'node_modules/@fontsource-variable/inter/LICENSE',
      'licenses/APCA.txt',
    )
  }

  for (const file of files) {
    const license = read(root + '/' + file)
    assert.ok(notices.includes(license.trim()), 'Missing ' + file)
  }

  for (const name of ['@vue/runtime-core', 'pinia', 'vue-router']) assert.ok(notices.includes(name + '@'), name)

  const server = read(root + '/dist/server/__static/NOTICES.txt')
  assert.ok(server.includes(project.trim()))
  if (app === 'dashboard') {
    for (const file of ['node_modules/vuetify/LICENSE.md', 'licenses/APCA.txt']) {
      assert.ok(server.includes(read(root + '/' + file).trim()), 'Missing ' + file)
    }
    const apca = read(root + '/node_modules/vuetify/lib/util/color/APCA.js')
    assert.ok(notices.includes(apca.slice(0, apca.indexOf('*/') + 2)), 'Review the upstream APCA notice')
  }
}
