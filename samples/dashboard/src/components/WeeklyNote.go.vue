<script setup lang="ts">
import ErrorBoundary from '@go-ssr/runtime/ErrorBoundary.go.vue'
import WeeklyContext from './WeeklyContext.go.vue'
</script>

<template>
  <p class="weekly-context">
    <ErrorBoundary>
      <WeeklyContext />
      <template #fallback="{ retry }">
        <strong>Weekly performance unavailable</strong>
        <button type="button" @click="retry">Retry weekly performance</button>
      </template>
    </ErrorBoundary>
    These estimates do not change your holdings.
  </p>
</template>
