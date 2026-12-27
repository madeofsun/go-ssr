<script setup lang="ts">
import { computed } from 'vue'
import type { Book } from '../../../core/reading.go'
import Counter from '../../../components/Counter.go.vue'
import { formatRating } from '../../../utils/format.go'

definePage({ name: 'book', props: true })

const props = defineProps<{
  readonly books: readonly Book[]
  readonly id: string
  readonly shelf: string
}>()

const selection = computed(() => props.books.filter(book => book.id === props.id))
</script>

<template>
  <main class="card">
    <article v-for="book in selection" :key="book.id">
      <h1>{{ book.title }}</h1>
      <p>{{ book.author ?? 'Anonymous' }}</p>
      <div class="summary">
        <strong>{{ book.read ? 'Finished' : 'On the reading list' }}</strong>
        <span v-if="book.rating !== undefined"> · {{ formatRating(book.rating) }} / 5</span>
      </div>
    </article>
    <h1 v-if="selection.length === 0">Book not found</h1>
    <h2>Reading sprints</h2>
    <Counter />
  </main>
</template>

<style scoped>
article h1 {
  text-wrap: balance;
}
</style>
