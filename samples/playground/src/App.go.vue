<script setup lang="ts">
import type { ReadingList } from './core/reading.go'
import { RouterView } from 'vue-router'

defineProps<ReadingList>()
</script>

<template>
  <RouterView :books="books" />
</template>
