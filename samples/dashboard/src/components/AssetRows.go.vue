<script setup lang="ts">
import { usePortfolioStore } from '../stores/portfolio.go'
import type { Asset } from '../core/portfolio.go'

defineProps<{ items: Asset[] }>()
const portfolio = usePortfolioStore()

const emit = defineEmits<{
  open: [symbol: string]
  compare: [symbol: string]
}>()
</script>

<template>
  <TransitionGroup tag="tbody" name="asset-row">
    <tr v-for="asset in items" :key="asset.symbol" @click="emit('open', asset.symbol)">
      <slot :asset="asset" :selected="portfolio.model.compared.includes(asset.symbol)" />
      <td>
        <button
          type="button"
          class="compare-toggle"
          :aria-label="'Compare ' + asset.symbol"
          :aria-pressed="portfolio.model.compared.includes(asset.symbol)"
          :disabled="portfolio.model.compared.length >= 3 && !portfolio.model.compared.includes(asset.symbol)"
          @click.stop="emit('compare', asset.symbol)"
        >
          <i :class="['ico', portfolio.model.compared.includes(asset.symbol) ? 'check' : 'plus']"></i>
        </button>
      </td>
    </tr>
  </TransitionGroup>
</template>
