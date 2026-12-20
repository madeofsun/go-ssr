<script setup lang="ts">
import { computed, ref } from 'vue'
import BookRow from './BookRow.vue'
import { visibleBooks, type ReadingList } from './reading'

const props = defineProps<ReadingList>()
const unreadOnly = ref(false)
const books = computed(() => visibleBooks(props.books, unreadOnly.value))
</script>

<template>
  <main>
    <header>
      <h1>Reading list</h1>
      <button type="button" :aria-pressed="unreadOnly" :disabled="props.books.length === 0"
        @click="unreadOnly = !unreadOnly">Unread only</button>
    </header>
    <ul>
      <BookRow v-for="book in books" :key="book.id" :book="book" />
    </ul>
    <p v-if="books.length === 0">No books to show.</p>
  </main>
</template>
