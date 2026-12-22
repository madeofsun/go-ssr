<script setup lang="ts">
import type { Asset } from '../core/portfolio.go'

defineProps<{ items: Asset[]; compared: string[] }>()
const emit$ = defineEmits<{ open: [symbol: string]; compare: [symbol: string] }>()
</script>

<template>
  <TransitionGroup tag="tbody" name="asset-row">
    <tr v-for="asset in items" :key="asset.symbol" @click="emit$('open', asset.symbol)">
      <slot :asset="asset" :selected="compared.includes(asset.symbol)" />
      <td>
        <button
          type="button"
          class="compare-toggle"
          :aria-label="'Compare ' + asset.symbol"
          :aria-pressed="compared.includes(asset.symbol)"
          :disabled="compared.length >= 3 && !compared.includes(asset.symbol)"
          @click.stop="emit$('compare', asset.symbol)"
        >
          <i :class="['ico', compared.includes(asset.symbol) ? 'check' : 'plus']"></i>
        </button>
      </td>
    </tr>
  </TransitionGroup>
</template>
