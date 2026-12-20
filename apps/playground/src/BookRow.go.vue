<script setup lang="ts">
import type { Book } from './reading.go'
import { formatFixed } from '@vue-go/runtime/format'

defineProps<{ readonly book: Book; readonly position: number; readonly showAuthors: boolean }>()
</script>

<template>
  <li :data-id="book.id">
    <div>
      <span class="position" v-if="position > 0">{{ position }}. </span><strong>{{ book.title }}</strong>
      <small v-show="showAuthors">{{ book.author ?? 'Anonymous' }}</small>
      <small v-if="book.rating !== undefined" class="rating">
        {{ formatFixed(book.rating ?? 0, 1) }} / 5
      </small>
    </div>
    <span v-if="book.read">Read</span>
  </li>
</template>

<style scoped>
li { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
li { padding: 1.25rem 0; border-bottom: 1px solid #d5dad4; overflow-wrap: anywhere; }
small { display: block; color: #596961; }
span { color: var(--accent); font-size: .85rem; }
.position { font-variant-numeric: tabular-nums; }
</style>
