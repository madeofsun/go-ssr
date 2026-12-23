<script setup lang="ts">
import { computed, ref } from 'vue'
import { useCounterStore } from '../../stores/counter.go'
import ClientOnly from '@go-ssr/runtime/ClientOnly.go.vue'
import PrintList from '../../components/PrintList.vue'
import BookRow from '../../components/BookRow.go.vue'
import Counter from '../../components/Counter.go.vue'
import ReadingCard from '../../components/ReadingCard.go.vue'
import { visibleBooks, type ShelfProps } from '../../core/reading.go'
import { onBeforeRouteLeave } from 'vue-router'

definePage({ name: 'list', props: true })

const props = defineProps<ShelfProps>()
const unreadOnly = ref(false)
const listTitle = ref('Reading list')
const showAuthors = ref(true)
const numbering = ref('plain')
const books = computed(() => visibleBooks(props.books, unreadOnly.value))
const counter = useCounterStore()

onBeforeRouteLeave(() => {
  if (listTitle.value !== 'Reading list') return window.confirm('Discard your custom list title?')
  return true
})
</script>

<template>
  <ReadingCard
    id="reading"
    :class="['reading-list', { filtered: unreadOnly, empty: books.length === 0 }]"
    :style="{ '--accent': unreadOnly ? '#214989' : '#25644f' }"
  >
    <template #header>
      <h1 v-if="props.books.length > 0">{{ unreadOnly ? 'Unread books' : listTitle }}</h1>
    </template>
    <template v-if="props.books.length > 0" #actions>
      <button type="button" :aria-pressed="unreadOnly" @click="unreadOnly = !unreadOnly">Unread only</button>
    </template>
    <details v-if="props.books.length > 0" class="settings">
      <summary>Display settings</summary>
      <div>
        <label>List title <input v-model.trim="listTitle" maxlength="60" /></label>
        <label
          >List format
          <select v-model="numbering">
            <option value="plain">Plain</option>
            <option value="numbered">Numbered</option>
          </select>
        </label>
        <label><input type="checkbox" v-model="showAuthors" /> Show authors</label>
        <ClientOnly>
          <PrintList :list-title="listTitle" />
          <template #fallback>
            <button type="button" data-print-fallback disabled>Print list</button>
          </template>
        </ClientOnly>
      </div>
    </details>
    <ul>
      <BookRow
        v-for="(book, i) in books"
        :key="book.id"
        :book="book"
        :shelf="props.shelf"
        :position="numbering === 'numbered' ? i + 1 : 0"
        :show-authors="showAuthors"
      />
    </ul>
    <p v-if="books.length === 0">No books to show.</p>
    <section class="sprints" aria-labelledby="sprint-title">
      <h2 id="sprint-title">Reading sprints</h2>
      <Counter />
      <progress aria-label="Reading sprints completed" max="5" :value="counter.count"></progress>
      <span>{{ counter.reachedGoal ? 'Goal reached' : 'Goal · 10 minutes' }}</span>
    </section>
  </ReadingCard>
</template>

<style scoped>
.settings {
  margin-bottom: 1rem;
  font-size: 0.9rem;
}
.sprints {
  margin-top: 1.75rem;
  padding: 1.25rem;
  background: #fff;
  border-radius: 0.75rem;
}
.sprints h2 {
  margin: 0 0 0.4rem;
  font:
    1.4rem Georgia,
    serif;
}
.sprints span {
  font-size: 0.85rem;
  color: #596961;
}
progress {
  display: block;
  width: 100%;
  height: 0.55rem;
  margin: 0.75rem 0 0.3rem;
  accent-color: var(--accent);
}
summary {
  color: var(--accent);
  cursor: pointer;
  width: fit-content;
}
.settings div {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 1rem;
  margin-top: 0.75rem;
}
input,
select {
  font: inherit;
  color: inherit;
  accent-color: var(--accent);
}
input:not([type]),
select {
  padding: 0.35rem 0.5rem;
  background: white;
  border: 1px solid #b1bdb5;
  border-radius: 0.35rem;
}
</style>
