<script setup lang="ts">
import type { ReadingList } from '../core/reading.go'
import { RouterLink, RouterView } from 'vue-router'
import validateShelf from '../middleware/validateShelf.go'

definePage({ name: 'shelf', meta: { middleware: [validateShelf] } })

defineProps<ReadingList>()
</script>

<template>
  <div class="library">
    <nav aria-label="Library">
      <RouterLink :to="{ name: 'list' }">Reading list</RouterLink>
      <RouterLink :to="{ name: 'progress' }">Progress</RouterLink>
    </nav>
    <RouterView :books="books" />
  </div>
</template>
