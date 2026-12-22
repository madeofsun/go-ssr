<script setup lang="ts">
import { computed, ref } from 'vue'
import ClientOnly from '@vue-go/runtime/ClientOnly.vue'
import PrintList from '../components/PrintList.client.vue'
import BookRow from '../components/BookRow.go.vue'
import ReadingCard from '../components/ReadingCard.go.vue'
import { visibleBooks, type ReadingList } from '../core/reading.go'

const props = defineProps<ReadingList>()
const unreadOnly = ref(false)
const listTitle = ref('Reading list')
const showAuthors = ref(true)
const numbering = ref('plain')
const books = computed(() => visibleBooks(props.books, unreadOnly.value))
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
        <label>List title <input v-model.trim="listTitle" maxlength="60"></label>
        <label>List format
          <select v-model="numbering">
            <option value="plain">Plain</option>
            <option value="numbered">Numbered</option>
          </select>
        </label>
        <label><input type="checkbox" v-model="showAuthors"> Show authors</label>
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
        v-for="(book, i) in books" :key="book.id" :book="book"
        :position="numbering === 'numbered' ? i + 1 : 0" :show-authors="showAuthors"
      />
    </ul>
    <p v-if="books.length === 0">No books to show.</p>
  </ReadingCard>
</template>

<style scoped>
.settings { margin-bottom: 1rem; font-size: .9rem; }
summary { color: var(--accent); cursor: pointer; width: fit-content; }
.settings div { display: flex; flex-wrap: wrap; align-items: center; gap: 1rem; margin-top: .75rem; }
input, select { font: inherit; color: inherit; accent-color: var(--accent); }
input:not([type]), select {
  padding: .35rem .5rem;
  background: white;
  border: 1px solid #b1bdb5;
  border-radius: .35rem;
}
</style>
