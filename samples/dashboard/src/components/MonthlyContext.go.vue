<script setup lang="ts">
import { loadPeriodPercent } from '../core/portfolio.go'

const percent = await loadPeriodPercent('1M')
</script>

<template>
  <strong>Portfolio last month · {{ percent }}</strong>
</template>
