<script setup lang="ts">
import { computed, ref } from 'vue'
import BookRow from './BookRow.vue'
import ReadingCard from './ReadingCard.vue'
import { visibleBooks, type ReadingList } from './reading'

const props = defineProps<ReadingList>()
const unreadOnly = ref(false)
const books = computed(() => visibleBooks(props.books, unreadOnly.value))
</script>

<template>
  <ReadingCard
    id="reading"
    :class="['reading-list', { filtered: unreadOnly, empty: books.length === 0 }]"
    :style="{ '--accent': unreadOnly ? '#214989' : '#25644f' }"
  >
    <template #header>
      <h1 v-if="props.books.length > 0">{{ unreadOnly ? 'Unread books' : 'Reading list' }}</h1>
    </template>
    <template v-if="props.books.length > 0" #actions>
      <button type="button" :aria-pressed="unreadOnly" @click="unreadOnly = !unreadOnly">Unread only</button>
    </template>
    <ul>
      <BookRow v-for="book in books" :key="book.id" :book="book" />
    </ul>
    <p v-if="books.length === 0">No books to show.</p>
  </ReadingCard>
</template>
