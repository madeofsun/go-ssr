import { cases } from '../../../tests/cases.mjs'
import { referenceServer } from './server.mjs'

const server = referenceServer(shelf => cases.find(item => item.name === shelf)?.state)
server.listen(4173, '127.0.0.1', () => console.log('Vue SSR reference at http://127.0.0.1:4173'))
