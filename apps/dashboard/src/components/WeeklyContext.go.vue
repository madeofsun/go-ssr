<script setup lang="ts">
import { loadWeekPercent } from '../core/portfolio.go'

const percent = await loadWeekPercent()
</script>

<template>
  <strong v-if="percent !== ''">Portfolio last week · {{ percent }}</strong>
  <strong v-else>Weekly performance unavailable</strong>
</template>
