import { createApp } from './app'
import type { ReadingList } from './reading'
import './style.css'

const state: ReadingList = JSON.parse(document.getElementById('state')!.textContent!)
createApp(state).mount('#app')
