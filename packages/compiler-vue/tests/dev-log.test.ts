import assert from 'node:assert/strict'
import test from 'node:test'
import { stripVTControlCharacters } from 'node:util'
import { createLogger } from 'vite'
import { logGo } from '../dist/dev-log.js'

test('Go SSR traces have their own timestamp and group upstream calls', t => {
  const logger = createLogger('silent')
  const info = t.mock.method(logger, 'info')
  const record = {
    method: 'GET',
    path: '/reading',
    total: '9ms',
    render: '42µs',
    housekeeping: '958µs',
    network: '8ms',
    requests: [
      { path: '/api/shelf', status: 200, time: '3ms' },
      { path: '/api/books', status: 503, time: '5ms' },
    ],
  }

  logGo(logger, '[go-ssr:access] ' + JSON.stringify(record))
  assert.equal(info.mock.callCount(), 1)
  const [message, options] = info.mock.calls[0].arguments
  assert.equal(options, undefined)

  const plain = stripVTControlCharacters(message)
  assert.match(plain, /^.+ \[go-ssr\] GET /)
  assert.doesNotMatch(plain, /\[vite\]|\[vue-go\]/)
  assert.equal(
    plain.slice(plain.indexOf('[go-ssr]')),
    '[go-ssr] GET /reading total=9ms render=42µs housekeeping=958µs network=8ms requests=2\n' +
      '  ├─ GET /api/shelf status=200 time=3ms\n' +
      '  └─ GET /api/books status=503 time=5ms',
  )
})
