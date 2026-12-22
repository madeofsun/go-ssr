<script setup lang="ts">
import { computed, ref } from 'vue'
import { formatFixed } from '@vue-go/runtime/format'
import { VAvatar } from 'vuetify/components'
import type { Position } from './portfolio.go'

defineProps<{ items: Position[]; hidden: boolean }>()
defineEmits<{ remove: [symbol: string]; clear: [] }>()
const change = ref(5)
const factor = computed(() => change.value / 100)
function impact(item: Position) {
  const delta = item.price * item.units * factor.value
  return (delta < 0 ? '−$' : '+$') + formatFixed(delta < 0 ? -delta : delta, 2)
}
</script>

<template>
  <section class="comparison" aria-label="Compare assets">
    <div class="scenario-head">
      <h3>Compare assets <span>{{ items.length }} / 3</span></h3>
      <label>
        Price change
        <input v-model.number="change" type="range" min="-20" max="20" step="1" />
        <output>{{ change > 0 ? '+' : '' }}{{ change }}%</output>
      </label>
      <button type="button" @click="$emit('clear')">Clear all</button>
    </div>
    <TransitionGroup tag="div" name="scenario" class="projections">
      <article v-for="item in items" :key="item.symbol" :aria-label="item.symbol">
        <VAvatar :class="['token', item.symbol]"><i></i></VAvatar>
        <div>
          <strong v-text="item.symbol" />
          <span>${{ formatFixed(item.price, 2) }} → ${{ formatFixed(item.price * (1 + factor), 2) }}</span>
          <small v-if="hidden">Position change · •••</small>
          <small v-else-if="item.units === 0">No position</small>
          <small v-else :class="{ red: change < 0 }">Position change · {{ impact(item) }}</small>
        </div>
        <button type="button" :aria-label="'Remove ' + item.symbol" @click="$emit('remove', item.symbol)">
          <i class="ico close"></i>
        </button>
      </article>
    </TransitionGroup>
    <p>Hypothetical prices. Your holdings and cash stay unchanged.</p>
  </section>
</template>
