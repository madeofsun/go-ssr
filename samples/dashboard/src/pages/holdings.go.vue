<script setup lang="ts">
import portfolioLoader from '../loaders/portfolio.go'
import AssetLedger from '../components/AssetLedger.go.vue'

definePage({ name: 'Holdings', meta: { layout: 'dashboard', loader: portfolioLoader } })
</script>

<template>
  <AssetLedger title="Holdings" :show-performance="true" />
</template>
