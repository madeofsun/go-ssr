<script setup lang="ts">
import portfolioLoader from '../loaders/portfolio.go'
import AssetLedger from '../components/AssetLedger.go.vue'

definePage({ name: 'Watchlist', meta: { layout: 'dashboard', loader: portfolioLoader } })
</script>

<template>
  <AssetLedger title="Watchlist" :show-performance="false" />
</template>
