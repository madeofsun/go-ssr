<script setup lang="ts">
import ErrorBoundary from '@go-ssr/runtime/ErrorBoundary.go.vue'
import WeeklyContext from './WeeklyContext.go.vue'
import MonthlyContext from './MonthlyContext.go.vue'
</script>

<template>
  <div class="performance-context">
    <p class="weekly-context">
      <Suspense>
        <ErrorBoundary>
          <WeeklyContext />
          <template #error="{ clearBoundaryError }">
            <strong>Weekly performance unavailable</strong>
            <button type="button" @click="clearBoundaryError">Retry weekly performance</button>
          </template>
        </ErrorBoundary>
        <template #fallback>Loading weekly performance…</template>
      </Suspense>
    </p>
    <p class="monthly-context">
      <Suspense>
        <ErrorBoundary>
          <MonthlyContext />
          <template #error="{ clearBoundaryError }">
            <strong>Monthly performance unavailable</strong>
            <button type="button" @click="clearBoundaryError">Retry monthly performance</button>
          </template>
        </ErrorBoundary>
        <template #fallback>Loading monthly performance…</template>
      </Suspense>
    </p>
    <p>These estimates do not change your holdings.</p>
  </div>
</template>
