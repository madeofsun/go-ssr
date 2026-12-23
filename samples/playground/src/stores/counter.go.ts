import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

export const useCounterStore = defineStore('counter', () => {
  const count = ref(0)
  const minutes = computed(() => count.value * 2)
  const reachedGoal = computed(() => minutes.value >= 10)

  const increment = $clientOnly(() => {
    count.value++
  })

  return { count, minutes, reachedGoal, increment }
})
