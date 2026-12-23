<script setup lang="ts">
import AssetLedger from '../components/AssetLedger.go.vue'

definePage({ name: 'Watchlist' })
</script>

<template>
  <AssetLedger title="Watchlist" :weekly="false" />
</template>
