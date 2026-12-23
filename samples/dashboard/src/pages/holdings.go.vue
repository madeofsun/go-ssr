<script setup lang="ts">
import AssetLedger from '../components/AssetLedger.go.vue'

definePage({ name: 'Holdings' })
</script>

<template>
  <AssetLedger title="Holdings" :weekly="true" />
</template>
