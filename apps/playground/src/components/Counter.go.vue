<script setup lang="ts">
import { computed, ref } from 'vue'

const props = defineProps<{ initial: number }>()
const emit$ = defineEmits<{ change: [value: number] }>()
const count = ref(props.initial)
const doubled = computed(() => count.value * 2)

function increment$() {
  count.value++
  emit$('change', count.value)
}
</script>

<template>
  <div class="counter">
    <output aria-live="polite">{{ count }} {{ count === 1 ? 'sprint' : 'sprints' }} · {{ doubled }} min</output>
    <button type="button" @click="increment$">Log 2 minutes</button>
  </div>
</template>

<style scoped>
.counter { display: flex; align-items: center; justify-content: space-between; gap: .75rem; flex-wrap: wrap; }
output { font-variant-numeric: tabular-nums; }
button { background: var(--accent); color: white; }
</style>
