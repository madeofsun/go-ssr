<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { VBtn, VCard, VChip } from 'vuetify/components'
import AssetLedger from '../components/AssetLedger.go.vue'
import { usePortfolioStore } from '../stores/portfolio.go'

definePage({ name: 'Overview' })

const portfolio = usePortfolioStore()
const { model, heldCount } = storeToRefs(portfolio)
const emit = defineEmits<{
  navigate: [page: 'Holdings', filter: string]
  open: [dialog: 'allocation' | 'filter']
  asset: [symbol: string]
  range: [period: string]
  retryChart: []
  privacy: []
  compare: [symbol: string]
  clearComparison: []
  export: []
}>()
</script>

<template>
  <section class="summary" aria-label="Performance">
    <VCard variant="flat" class="panel balance">
      <div class="total-label">
        Total balance<button
          :aria-label="model.hidden ? 'Show balances' : 'Hide balances'"
          @click="emit('privacy')"
        >
          <i :class="['ico', model.hidden ? 'reveal' : 'eye']"></i>
        </button>
      </div>
      <div class="balance-main">
        <h2>{{ model.hidden ? '••••••' : model.balance }}</h2>
      </div>
      <div v-if="model.trend" class="returns">
        <VChip class="change positive" variant="flat"><i class="ico up"></i>{{ model.trend.percent }}</VChip>
        <strong v-if="!model.hidden">{{ model.trend.gain }}</strong
        ><span>{{ model.trend.period }}</span>
      </div>
      <div class="periods" aria-label="Performance period">
        <button
          v-for="range in model.ranges"
          :key="range"
          :aria-pressed="model.selectedRange === range"
          @click="emit('range', range)"
        >
          {{ range }}
        </button>
      </div>
      <div v-if="model.trend" class="chart">
        <div class="axis">
          <div v-for="tick in model.trend.ticks" :key="tick">
            <span>{{ model.hidden ? '•••' : tick }}</span>
          </div>
        </div>
        <div class="plot">
          <svg
            viewBox="0 0 640 200"
            preserveAspectRatio="none"
            role="img"
            aria-label="Portfolio value over time"
          >
            <defs>
              <linearGradient id="wash" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stop-color="#16af83" stop-opacity=".27" />
                <stop offset="100%" stop-color="#16af83" stop-opacity=".015" />
              </linearGradient>
            </defs>
            <path :d="model.trend.fill" fill="url(#wash)" />
            <path
              :d="model.trend.path"
              fill="none"
              stroke="#069870"
              stroke-width="2.6"
              stroke-linecap="round"
              stroke-linejoin="round"
              vector-effect="non-scaling-stroke"
            />
          </svg>
          <span class="endpoint" :style="{ top: model.trend.end }"></span>
          <div class="dates">
            <span v-for="label in model.trend.dates" :key="label">{{ label }}</span>
          </div>
        </div>
      </div>
      <div v-else class="chart chart-missing">
        <p role="status">Performance chart unavailable for this period.</p>
        <button type="button" @click="emit('retryChart')">Retry chart</button>
      </div>
    </VCard>
    <VCard variant="flat" class="panel allocation">
      <div class="section-title">
        <h2>Allocation</h2>
        <VBtn
          variant="text"
          class="small-icon"
          aria-label="Allocation details"
          @click="emit('open', 'allocation')"
          ><i class="ico expand"></i
        ></VBtn>
      </div>
      <div class="ring" :style="{ background: model.donut }">
        <div>
          <strong>{{ heldCount }}</strong
          ><span>Assets</span>
        </div>
      </div>
      <div class="legend">
        <button
          v-for="segment in model.segments"
          :key="segment.name"
          @click="segment.name === 'Cash' ? emit('open', 'allocation') : emit('navigate', 'Holdings', segment.name)"
        >
          <i :style="{ background: segment.color }"></i><span>{{ segment.name }}</span
          ><strong>{{ segment.share }}</strong>
        </button>
      </div>
    </VCard>
  </section>
  <AssetLedger
    title="Holdings"
    :weekly="false"
    @open="emit('open', $event)"
    @asset="emit('asset', $event)"
    @compare="emit('compare', $event)"
    @clear-comparison="emit('clearComparison')"
    @export="emit('export')"
  />
</template>
