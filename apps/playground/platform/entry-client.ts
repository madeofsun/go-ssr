import { createApp } from './app'
import type { ReadingList } from '../src/core/reading.go'
import '../src/style.css'

const state: ReadingList = JSON.parse(document.getElementById('state')!.textContent!)
const stores = JSON.parse(document.getElementById('pinia-state')!.textContent!)
createApp(state, stores).app.mount('#app')
