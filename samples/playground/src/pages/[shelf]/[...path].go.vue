<script setup lang="ts">
import { RouterLink } from 'vue-router'
import type { Book } from '../../core/reading.go'

definePage({ name: 'notFound', props: true })

defineProps<{
  readonly shelf: string
  readonly books: readonly Book[]
  readonly path: string
}>()
</script>

<template>
  <main class="card">
    <h1>Page not found</h1>
    <p>There’s no page at <code>/{{ shelf }}/{{ path }}</code>.</p>
    <RouterLink :to="{ name: 'list' }">Return to the reading list</RouterLink>
  </main>
</template>
