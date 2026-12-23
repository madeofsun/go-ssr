<script setup lang="ts">
import { useCounterStore } from '../stores/counter.go'

const counter = useCounterStore()
</script>

<template>
  <div class="counter">
    <output aria-live="polite"
      >{{ counter.count }} {{ counter.count === 1 ? 'sprint' : 'sprints' }} · {{ counter.minutes }} min</output
    >
    <button type="button" @click="counter.increment">Log 2 minutes</button>
  </div>
</template>

<style scoped>
.counter {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
}
output {
  font-variant-numeric: tabular-nums;
}
button {
  background: var(--accent);
  color: white;
}
</style>
