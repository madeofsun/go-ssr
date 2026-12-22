<script setup lang="ts">
import type { ReadingList } from './core/reading.go'
import ReadingListPage from './pages/ReadingListPage.go.vue'

defineProps<ReadingList>()
</script>

<template>
  <ReadingListPage :books="books" />
</template>
