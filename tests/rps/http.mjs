import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { availableParallelism, cpus } from 'node:os'
import { promisify } from 'node:util'

const run = promisify(execFile)
export const env = { ...process.env, GOMAXPROCS: '4' }
const rounds = 3
const duration = '3s'

const runSample = async (port, path, bytes, concurrency) => {
  const args = ['-port', port, '-path', path, '-bytes', bytes, '-c', concurrency, '-duration', duration]
  const { stdout } = await run('./dist/rps', args.map(String), { env })
  return JSON.parse(stdout)
}

export const benchmark = async (servers, pages, connections = [1, 16, 64]) => {
  console.log(
    cpus()[0].model,
    availableParallelism(),
    'logical CPUs, Node',
    process.version,
    (await run('go', ['version'])).stdout.trim(),
    'GOMAXPROCS=4',
  )
  console.log(`${rounds} rounds per case, 1s warmup + ${duration} measured, latency in ms`)

  const summary = []

  for (const { path, label } of pages) {
    const bodies = await Promise.all(
      Object.values(servers).map(async port => {
        const res = await fetch(`http://127.0.0.1:${port}${path}`, { redirect: 'error' })
        assert.equal(res.status, 200)
        return Buffer.from(await res.arrayBuffer())
      }),
    )

    assert.ok(bodies[0].equals(bodies[1]), `HTML differs for ${label}`)
    const bytes = bodies[0].length
    console.log(`${label}, identical ${bytes}-byte responses`)

    for (const concurrency of connections) {
      const samples = { Node: [], Go: [] }
      for (let round = 0; round < rounds; round++) {
        const order = Object.keys(servers)
        // Alternate which server runs first to balance warmup effects.
        if (round % 2) order.reverse()
        for (const name of order) {
          const sample = await runSample(servers[name], path, bytes, concurrency)
          samples[name].push(sample)
        }

        const nodeRps = Math.round(samples.Node[round].rps)
        const goRps = Math.round(samples.Go[round].rps)
        console.log(`  c=${concurrency} round ${round + 1}  Node ${nodeRps}  Go ${goRps} RPS`)
      }

      for (const [name, values] of Object.entries(samples)) {
        const median = key => values.map(v => v[key]).sort((a, b) => a - b)[Math.floor(rounds / 2)]
        summary.push({
          page: label,
          c: concurrency,
          server: name,
          RPS: Math.round(median('rps')),
          p50: median('p50').toFixed(3),
          p95: median('p95').toFixed(3),
          p99: median('p99').toFixed(3),
        })
      }
    }
  }

  console.table(summary)
}
