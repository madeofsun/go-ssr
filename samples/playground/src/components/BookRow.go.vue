<script setup lang="ts">
import { RouterLink } from 'vue-router'
import type { Book } from '../core/reading.go'
import { formatRating } from '../utils/format.go'

defineProps<{
  readonly book: Book
  readonly shelf: string
  readonly position: number
  readonly showAuthors: boolean
}>()
</script>

<template>
  <li :data-id="book.id">
    <div>
      <span class="position" v-if="position > 0">{{ position }}. </span
      ><strong><RouterLink :to="{ name: 'book', params: { shelf, id: book.id } }">{{ book.title }}</RouterLink></strong>
      <small v-show="showAuthors">{{ book.author ?? 'Anonymous' }}</small>
      <small v-if="book.rating !== undefined" class="rating"> {{ formatRating(book.rating) }} / 5 </small>
    </div>
    <span v-if="book.read">Read</span>
  </li>
</template>

<style scoped>
li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}
li {
  padding: 1.25rem 0;
  border-bottom: 1px solid #d5dad4;
  overflow-wrap: anywhere;
}
small {
  display: block;
  color: #596961;
}
span {
  color: var(--accent);
  font-size: 0.85rem;
}
.position {
  font-variant-numeric: tabular-nums;
}
</style>
