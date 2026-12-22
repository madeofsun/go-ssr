import { createWebHistory } from 'vue-router'
import { createApp } from './app'
import type { ReadingList } from '../src/core/reading.go'
import '../src/style.css'

const state: ReadingList = JSON.parse(document.getElementById('state')!.textContent!)
const stores = JSON.parse(document.getElementById('pinia-state')!.textContent!)
const { app, router } = createApp(state, createWebHistory(), stores)
await router.isReady()
app.mount('#app')
