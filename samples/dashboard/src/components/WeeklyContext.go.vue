<script setup lang="ts">
import { loadPeriodPercent } from '../core/portfolio.go'

const percent = await loadPeriodPercent('1W')
</script>

<template>
  <strong>Portfolio last week · {{ percent }}</strong>
</template>
