<script setup lang="ts">
import { loadWeekPercent } from '../core/portfolio.go'

const percent = await loadWeekPercent()
</script>

<template>
  <p class="weekly-context">
    <strong v-if="percent !== ''">Portfolio last week · {{ percent }}</strong>
    <strong v-else>Weekly performance unavailable</strong>
    These estimates do not change your holdings.
  </p>
</template>
