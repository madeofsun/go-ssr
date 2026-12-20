<script setup lang="ts">
import type { Book } from './reading'

defineProps<{ readonly book: Book }>()
</script>

<template>
  <li :data-id="book.id">
    <div>
      <strong>{{ book.title }}</strong>
      <small v-if="book.author !== null">{{ book.author ?? 'Anonymous' }}</small>
    </div>
    <span v-if="book.read">Read</span>
  </li>
</template>
