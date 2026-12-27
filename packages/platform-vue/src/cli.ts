import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build, createServer } from 'vite'
import { generate } from './generate.js'
import type { Project } from './project.js'
import { vueGo } from './vite.js'

const usage = 'go-ssr generate [--check] | typecheck | dev | build | preview [server flags]'

const main = async () => {
  const [, , command, ...args] = process.argv
  if (command === '--help' || !command) return console.log(usage)
  if (command === 'preview') return execFileSync(resolve('dist/server'), args, { stdio: 'inherit' })

  const development = command === '--dev' && args.length === 1
  const check = command === 'generate' && args.length === 1 && args[0] === '--check'
  if (!development && !check && (args.length || !['dev', 'generate', 'typecheck', 'build'].includes(command))) {
    throw new Error(usage)
  }

  const config = resolve('go-ssr.config.ts')
  const project: Project = (await import(pathToFileURL(config).href)).default
  const { root, vite } = project
  const run = (binary: string, flags: string[]) => execFileSync(binary, flags, { cwd: root, stdio: 'inherit' })

  await generate(project, {
    typesOnly: command === 'typecheck' || command === 'dev',
    check,
    development,
    output: development ? args[0] : undefined,
  })
  if (process.exitCode || command === 'generate' || development) return

  if (command !== 'dev') {
    const require = createRequire(config)
    run(process.execPath, [require.resolve('vue-tsc/bin/vue-tsc.js'), '--noEmit'])
    if (command === 'typecheck') return
  }

  const options = vueGo({
    ...vite,
    root,
    generator: fileURLToPath(import.meta.url),
    inputs: [config, ...(project.watch ?? [])],
  })
  const viteConfig = { ...options, configFile: false as const }
  if (command === 'dev') {
    const server = await createServer(viteConfig)
    await server.listen()
    server.printUrls()
    return
  }

  await build(viteConfig)
  const tags = vite?.tags?.join(',')
  const flags = tags ? ['-tags', tags] : []
  run('go', ['build', '-mod=mod', ...flags, './.go-ssr/go/...'])
  run('go', [
    'build',
    '-mod=mod',
    ...flags,
    '-o',
    'dist/server',
    resolve(fileURLToPath(root), vite?.platformDir ?? 'platform'),
  ])
}

await main()
