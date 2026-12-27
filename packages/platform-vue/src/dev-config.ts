import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runnerImport } from 'vite'
import { generate } from './generate.js'
import type { Project } from './project.js'
import { projectVite } from './vite.js'

// Load the local module graph afresh on restart, including imports that
// would otherwise stay in Node's module cache across config edits.
const config = resolve('go-ssr.config.ts')
const { module, dependencies } = await runnerImport<{ default: Project }>(config)
const project = module.default
const resolved = await generate(project, { typesOnly: true })
const options = projectVite({
  ...resolved,
  vite: {
    ...project.vite,
    generator: fileURLToPath(new URL('./cli.js', import.meta.url)),
    inputs: [...(project.vite?.inputs ?? []), ...(project.watch ?? [])],
  },
})
options.plugins?.push({
  name: 'go-ssr-project-config',
  configResolved(vite) {
    vite.configFileDependencies.push(config, ...dependencies)
  },
})

export default options
