import { styleText } from 'node:util'
import type { Logger } from 'vite'

type RequestLog = {
  method: string
  path: string
  total: string
  render: string
  housekeeping: string
  network: string
  requests: {
    path: string
    status: number
    time: string
  }[]
}

const accessPrefix = '[go-ssr:access] '
const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: 'numeric', second: 'numeric' })
const accessTag = styleText(['bold', 'green'], '[go-ssr]')
const serverTag = styleText(['gray', 'dim'], '(server)')
const field = (label: string, value: string) => styleText('dim', label + '=') + value

const statusColor = (status: number) => {
  if (status === 0 || status >= 500) return 'red'
  return status >= 300 ? 'yellow' : 'green'
}

const formatAccess = ({ method, path, total, render, housekeeping, network, requests }: RequestLog) => {
  const summary = [
    styleText('green', method),
    path,
    field('total', styleText('bold', total)),
    field('render', styleText('cyan', render)),
    field('housekeeping', housekeeping),
    field('network', network),
    field('requests', String(requests.length)),
  ].join(' ')

  const rows = requests.map(({ path, status, time }, index) => {
    const branch = styleText('dim', index === requests.length - 1 ? '  └─' : '  ├─')
    const color = statusColor(status)
    return [branch, 'GET', path, field('status', styleText(color, String(status))), field('time', time)].join(' ')
  })
  const header = [styleText('dim', clock.format()), accessTag, summary].join(' ')
  return [header, ...rows].join('\n')
}

// Vite adds its own [vite] prefix whenever timestamp is enabled. Give
// access traces their own header while respecting the configured logger.
export const logGo = (logger: Logger, line: string) => {
  let trace: string | undefined
  if (line.startsWith(accessPrefix)) {
    try {
      trace = formatAccess(JSON.parse(line.slice(accessPrefix.length)))
    } catch {
      // Preserve ordinary application output that happens to use our prefix.
    }
  }
  if (trace) return logger.info(trace)
  logger.info(line, { timestamp: true, environment: serverTag })
}
