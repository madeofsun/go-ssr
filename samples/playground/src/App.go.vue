<script setup lang="ts">
import type { ReadingList } from './core/reading.go'
import { Layout, Page } from '@go-ssr/platform-vue'

defineProps<ReadingList>()
</script>

<template>
  <Layout><Page :books="books" /></Layout>
</template>
