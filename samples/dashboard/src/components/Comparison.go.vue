<script setup lang="ts">
import { computed, ref } from 'vue'
import { formatFixed } from '@go-ssr/runtime/format'
import { VAvatar } from 'vuetify/components'
import WeeklyNote from './WeeklyNote.go.vue'
import ScenarioNote from './ScenarioNote.go.vue'
import type { Position } from '../core/portfolio.go'

const props = defineProps<{
  items: Position[]
  weekly: boolean
}>()

const emit = defineEmits<{
  remove: [symbol: string]
  clear: []
}>()

const note = computed(() => (props.weekly ? WeeklyNote : ScenarioNote))
const change = ref(5)
const factor = computed(() => change.value / 100)

const impact = (item: Position) => {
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
      <button type="button" @click="emit('clear')">Clear all</button>
    </div>
    <TransitionGroup tag="div" name="scenario" class="projections">
      <article v-for="item in items" :key="item.symbol" :aria-label="item.symbol">
        <VAvatar :class="['token', item.symbol]"><i></i></VAvatar>
        <div>
          <strong v-text="item.symbol" />
          <span>${{ formatFixed(item.price, 2) }} → ${{ formatFixed(item.price * (1 + factor), 2) }}</span>
          <slot :name="item.symbol" :amount="impact(item)" :down="change < 0" />
        </div>
        <button type="button" :aria-label="'Remove ' + item.symbol" @click="emit('remove', item.symbol)">
          <i class="ico close"></i>
        </button>
      </article>
    </TransitionGroup>
    <Suspense>
      <component :is="note" />
      <template #fallback><p>Loading weekly performance…</p></template>
    </Suspense>
    <Teleport to="#comparison-status">
      <span>Comparing {{ items.length }} of 3 assets at {{ change }}% price change.</span>
    </Teleport>
  </section>
</template>
