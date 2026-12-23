<script setup lang="ts">
import { onErrorCaptured, ref } from 'vue'
import WeeklyContext from './WeeklyContext.go.vue'

const failed = ref(false)
onErrorCaptured(() => {
  failed.value = true
  return false
})
</script>

<template>
  <p class="weekly-context">
    <strong v-if="failed">Weekly performance unavailable</strong>
    <WeeklyContext v-else />
    These estimates do not change your holdings.
  </p>
</template>
