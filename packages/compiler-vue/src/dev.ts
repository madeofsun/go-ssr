import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import type { Plugin, ViteDevServer } from 'vite'
import { logGo } from './dev-log.js'

const run = promisify(execFile)
const outputDir = '.go-ssr/go'

type DevOptions = {
  tags?: string[]
  watch?: string[]
  generator?: string
  inputs?: string[]
  platformDir?: string
}

type Backend = {
  child: ChildProcess
  port: number
  requests: number
}

// Go still resolves the application's normal import paths. Mask deleted pages
// as well as replacing existing files so production output can stay untouched.
const overlay = (root: string, dir: string) => {
  const generated = join(dir, outputDir)
  const replace: Record<string, string> = {}
  for (const file of globSync(outputDir + '/**/*.go', { cwd: root })) replace[join(root, file)] = ''
  for (const file of globSync('**/*.go', { cwd: generated })) {
    replace[join(root, outputDir, file)] = join(generated, file)
  }

  const path = join(dir, 'overlay.json')
  writeFileSync(path, JSON.stringify({ Replace: replace }))
  return path
}

const supervise = (server: ViteDevServer, options: DevOptions) => {
  const { root, logger } = server.config
  const platform = resolve(root, options.platformDir ?? 'platform')
  const generator = options.generator ?? join(platform, 'generate.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'vue-go-dev-'))
  const controller = new AbortController()
  const { signal } = controller
  const children = new Set<ChildProcess>()
  const hot = server.environments.client.hot
  let active: Backend | undefined
  let failure: Error | undefined
  let pending: Promise<void> | undefined
  let routes: string | undefined
  let regenerate = true
  let revision = 0
  let reload = false

  const report = (error: Error) => {
    failure = error
    logger.error(error.message, { timestamp: true })
    hot.send({ type: 'error', err: { message: error.message, stack: '', plugin: 'vue-go-dev' } })
  }

  const start = (binary: string, shell: string) =>
    new Promise<Backend>((ready, reject) => {
      const child = spawn(binary, ['-addr', '127.0.0.1:0'], { cwd: root })
      children.add(child)
      let stderr = ''
      child.stderr.on('data', chunk => {
        stderr = (stderr + chunk).slice(-4096)
        process.stderr.write(chunk)
      })

      const timer = setTimeout(() => {
        child.kill()
        reject(new Error('Go server did not start within 10 seconds'))
      }, 10000)
      child.on('error', reject)
      child.stdin.on('error', reject)
      child.stdin.end(shell)
      createInterface({ input: child.stdout }).on('line', line => {
        const match = /^http:\/\/127\.0\.0\.1:(\d+)$/.exec(line)
        if (!match) return logGo(logger, line)
        clearTimeout(timer)
        ready({ child, port: Number(match[1]), requests: 0 })
      })
      child.once('close', code => {
        clearTimeout(timer)
        children.delete(child)
        const error = new Error(stderr || `Go server exited (${code})`)
        reject(error)
        if (!signal.aborted && active?.child === child) report(error)
      })
    })

  // Serialize generation and linking, coalescing saves while a build is in
  // flight. Only the latest successful revision may receive new requests.
  const build = async () => {
    while (!signal.aborted) {
      const current = revision
      await delay(50)
      if (current !== revision || signal.aborted) continue

      try {
        const binary = join(dir, 'server')
        let nextRoutes = routes
        if (regenerate) {
          const result = await run(process.execPath, [generator, '--dev', join(dir, outputDir)], {
            cwd: root,
            signal,
          })
          if (current !== revision || signal.aborted) continue
          nextRoutes = result.stdout
        }

        const tags = [...(options.tags ?? []), 'dev'].join(',')
        await run('go', ['build', '-tags', tags, '-overlay', overlay(root, dir), '-o', binary, platform], {
          cwd: root,
          signal,
        })
        if (current !== revision || signal.aborted) continue

        // A single watcher avoids a race between Vue Router's independent
        // HMR updates and the Go build. Rescan only on structural changes.
        if (routes !== undefined && nextRoutes !== routes) {
          // The old server closes this plugin while restarting.
          void server.restart().catch(report)
          return
        }

        routes = nextRoutes
        regenerate = false

        const shell = await server.transformIndexHtml('/index.html', readFileSync(join(root, 'index.html'), 'utf8'))
        const next = await start(binary, shell)
        if (current !== revision || signal.aborted) {
          next.child.kill()
          continue
        }

        const previous = active
        active = next
        if (previous?.requests === 0) previous.child.kill()
        logGo(logger, 'SSR ready')
        if (reload || failure) hot.send({ type: 'full-reload' })
        failure = undefined
        reload = false
      } catch (error) {
        if (current !== revision || signal.aborted) continue
        const message =
          error instanceof Error && 'stderr' in error && typeof error.stderr === 'string'
            ? error.stderr.trim() || error.message
            : String(error)
        report(new Error(message))
      }
      break
    }
  }

  const rebuild = ({ refresh = false, generate = false } = {}) => {
    regenerate ||= generate
    reload ||= refresh
    revision++
    pending ??= build().finally(() => {
      pending = undefined
    })
  }

  server.httpServer?.once('listening', () => rebuild())
  const stop = () => {
    controller.abort()
    for (const child of children) child.kill()
  }
  const dispose = () => {
    if (!signal.aborted) stop()
    rmSync(dir, { recursive: true, force: true })
  }
  process.once('exit', dispose)

  return {
    rebuild,
    generator,
    async close() {
      stop()
      await pending
      process.off('exit', dispose)
      dispose()
    },
    mount() {
      server.middlewares.use(async (req, res, next) => {
        // Vite already handled modules, styles, assets and its HMR socket.
        // Never hydrate HTML from an old binary against newer client modules.
        while (pending) await pending
        if (res.destroyed) return
        if (failure || !active) return next(failure ?? new Error('Go server unavailable'))

        const backend = active
        backend.requests++
        const upstream = request(
          {
            hostname: '127.0.0.1',
            port: backend.port,
            path: req.url,
            method: req.method,
            headers: req.headers,
          },
          response => {
            res.writeHead(response.statusCode!, response.headers)
            response.on('error', () => res.destroy())
            response.pipe(res)
          },
        )
        upstream.on('error', next)
        res.once('close', () => {
          upstream.destroy()
          if (--backend.requests === 0 && backend !== active) backend.child.kill()
        })
        req.pipe(upstream)
      })
    },
  }
}

export const vueGoDev = (options: DevOptions): Plugin => {
  let supervisor: ReturnType<typeof supervise>
  let moduleFile: string
  let extra: string[]
  let inputs: string[]

  return {
    name: 'vue-go-dev',
    apply: (_, env) => env.command === 'serve' && !env.isPreview,
    enforce: 'post',
    config: () => ({ appType: 'custom' }),
    async configureServer(server) {
      const { root } = server.config
      const { stdout } = await run('go', ['env', 'GOMOD'], { cwd: root })
      moduleFile = stdout.trim()
      if (!moduleFile.endsWith('go.mod')) throw new Error(`No go.mod found for ${root}`)
      inputs = (options.inputs ?? []).map(path => resolve(root, path))
      extra = [
        ...inputs,
        moduleFile,
        join(dirname(moduleFile), 'go.sum'),
        ...(options.watch ?? []).map(path => resolve(root, path)),
      ]
      server.watcher.add(extra)
      supervisor = supervise(server, options)
      return supervisor.mount
    },
    hotUpdate({ file, modules, type, server }) {
      if (this.environment.name !== 'client') return
      const path = relative(server.config.root, file).split(sep).join('/')
      if (path.startsWith(outputDir + '/')) return
      if (path.endsWith('.go.vue')) {
        // plugin-vue has already selected the affected blocks.
        if (modules.length && modules.every(mod => mod.url.includes('type=style'))) return
        supervisor.rebuild({ refresh: type !== 'update', generate: true })
        return
      }
      if (path === 'index.html') {
        supervisor.rebuild()
        return
      }

      const inputChanged = inputs.some(dir => file === dir || file.startsWith(dir + sep))
      const pluginChanged = /^src\/plugins\/[^/]+\.(go|ts)$/.test(path)
      const generate =
        inputChanged || pluginChanged || path.endsWith('.go.ts') || file === supervisor.generator || file === moduleFile
      if (generate || path.endsWith('.go') || extra.some(dir => file === dir || file.startsWith(dir + sep))) {
        supervisor.rebuild({ refresh: true, generate })
        return []
      }
    },
    closeBundle() {
      return supervisor?.close()
    },
  }
}
