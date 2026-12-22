<script setup lang="ts">
import { computed, ref } from 'vue'
import { VAvatar } from 'vuetify/components'
import type { Asset } from '../../core/portfolio.go'

const props = defineProps<{ assets: Asset[] }>()
const emit$ = defineEmits<{ select: [symbol: string] }>()
const query = ref('')
const results = computed(() => {
  const term = query.value.toLowerCase().trim()
  return props.assets.filter(asset => (asset.symbol + ' ' + asset.name).toLowerCase().includes(term))
})
</script>

<template>
  <input v-model="query" autofocus aria-label="Asset search" placeholder="Search by name or symbol" />
  <button v-for="a in results" :key="a.symbol" class="choice" @click="emit$('select', a.symbol)">
    <VAvatar :class="['token', a.symbol]"><i></i></VAvatar>{{ a.name }}<small>{{ a.symbol }}</small>
  </button>
  <p v-if="!results.length">No matching assets.</p>
</template>
