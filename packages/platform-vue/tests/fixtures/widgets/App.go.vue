<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import ClientOnly from '@go-ssr/runtime/ClientOnly.go.vue'

const Counter = defineAsyncComponent(() => import('./Counter.go.vue'))
const Editor = defineAsyncComponent(() => import('./Editor.vue'))
</script>

<template>
  <main>
    <Counter />
    <div style="height: 150vh"></div>
    <ClientOnly when="visible">
      <Editor />
      <template #fallback><p role="status">Loading editor…</p></template>
    </ClientOnly>
  </main>
</template>

<style scoped>
main {
  padding: 1rem;
}
</style>
