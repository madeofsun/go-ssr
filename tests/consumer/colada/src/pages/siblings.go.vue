<script setup lang="ts">
import ErrorBoundary from '@go-ssr/runtime/ErrorBoundary.go.vue'
import Awaited from '../components/Awaited.go.vue'
import DelayedHead from '../components/DelayedHead.go.vue'
import QueryDetails from '../components/QueryDetails.go.vue'

definePage({ name: 'siblings' })
</script>

<template>
  <main>
    <QueryDetails target="first" />
    <Awaited target="sibling" />
    <DelayedHead />
    <ErrorBoundary>
      <Awaited target="inner" />
      <QueryDetails target="last" />
      <template #fallback>Failed</template>
    </ErrorBoundary>
  </main>
</template>
