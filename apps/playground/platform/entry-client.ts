import { createApp } from './app'
import type { ReadingList } from '../src/reading.go'
import '../src/style.css'

const state: ReadingList = JSON.parse(document.getElementById('state')!.textContent!)
createApp(state).mount('#app')
