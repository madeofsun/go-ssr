<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import type { Book } from '../../../core/reading.go'
import Counter from '../../../components/Counter.go.vue'
import validateProgress from '../../../middleware/validateProgress.go'

definePage({ name: 'progress', props: true, meta: { middleware: [validateProgress] } })

const props = defineProps<{
  readonly shelf: string
  readonly books: readonly Book[]
  readonly section?: string
}>()
const finished = computed(() => props.books.filter(book => book.read))
const unread = computed(() => props.section === 'unread')
const selection = computed(() => (unread.value ? props.books.filter(book => !book.read) : finished.value))
</script>

<template>
  <main class="card">
    <h1>Reading progress</h1>
    <section class="summary">
      <h2>{{ finished.length }} of {{ books.length }} books finished</h2>
      <progress
        v-if="books.length > 0"
        aria-label="Books finished"
        :max="books.length"
        :value="finished.length"
      ></progress>
      <p v-else>Your reading list is empty.</p>
      <div v-if="books.length > 0" class="progress-filter">
        <strong>{{ unread ? 'Still to read' : 'Finished' }}</strong>
        <RouterLink v-if="unread" :to="{ name: 'progress' }">Show finished books</RouterLink>
        <RouterLink v-else :to="{ name: 'progress', params: { shelf: props.shelf, section: 'unread' } }"
          >Show unread books</RouterLink
        >
      </div>
      <ul v-if="selection.length > 0">
        <li v-for="book in selection" :key="book.id">
          <RouterLink :to="{ name: 'book', params: { shelf: props.shelf, id: book.id } }">{{ book.title }}</RouterLink>
        </li>
      </ul>
    </section>
    <h2>Reading sprints</h2>
    <Counter />
  </main>
</template>
