<script setup lang="ts">
import { usePortfolioLoader } from '../loaders/portfolio.go'
import AssetLedger from '../components/AssetLedger.go.vue'

definePage({ name: 'Holdings', meta: { layout: 'dashboard', loaders: [usePortfolioLoader] } })
</script>

<template>
  <AssetLedger title="Holdings" :show-performance="true" />
</template>
