<script setup lang="ts">
import { usePortfolioLoader } from '../loaders/portfolio.go'
import AssetLedger from '../components/AssetLedger.go.vue'

definePage({ name: 'Watchlist', meta: { layout: 'dashboard', loaders: [usePortfolioLoader] } })
</script>

<template>
  <AssetLedger title="Watchlist" :show-performance="false" />
</template>
