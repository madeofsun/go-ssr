import { readFileSync } from 'node:fs'
import { referenceServer } from './server.mjs'

const fixture = new URL('../../../tests/fixtures/reading.json', import.meta.url)
const server = referenceServer(() => JSON.parse(readFileSync(fixture, 'utf8')))
server.listen(4173, '127.0.0.1', () => console.log('Vue SSR reference at http://127.0.0.1:4173'))
