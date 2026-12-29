<script setup lang="ts">
import { usePluginServices } from '@go-ssr/platform-vue'
import { storeToRefs } from 'pinia'
import { computed } from 'vue'
import { VAvatar, VBtn, VCard, VDialog } from 'vuetify/components'
import { usePortfolioStore } from '../stores/portfolio.go'
import type { Order } from '../core/portfolio.client'
import AssetDetails from './dialogs/AssetDetails.vue'
import AssetSearch from './dialogs/AssetSearch.vue'
import TradeForm from './dialogs/TradeForm.vue'

const { accountName, accountInitials } = usePluginServices()

const { model: portfolio } = storeToRefs(usePortfolioStore())
const dialog = defineModel<string>({ required: true })
const ticker = defineModel<string>('ticker', { required: true })
const emit = defineEmits<{
  asset: [symbol: string]
  trade: [order: Order]
  filter: [group: string]
  privacy: []
  exportHoldings: []
}>()

const position = computed(() => portfolio.value.positions.find(p => p.symbol === ticker.value))
const titles: Record<string, string> = {
  trade: 'Add transaction',
  asset: 'Asset details',
  unavailable: 'Asset details',
  filter: 'Filter by type',
  allocation: 'Asset allocation',
  notifications: 'Notifications',
  profile: 'Personal account',
  search: 'Search assets',
}

const saveTrade = (order: Order) => {
  emit('trade', order)
  dialog.value = ''
}

const selectFilter = (group: string) => {
  emit('filter', group)
  dialog.value = ''
}

const exportHoldings = () => {
  emit('exportHoldings')
  dialog.value = ''
}

const togglePrivacy = () => {
  emit('privacy')
  dialog.value = ''
}
</script>

<template>
  <VDialog :model-value="true" max-width="420" @update:model-value="dialog = ''">
    <VCard class="popup">
      <div class="section-title">
        <h2>{{ titles[dialog] }}</h2>
        <VBtn variant="text" class="small-icon" aria-label="Close" @click="dialog = ''">
          <i class="ico close"></i>
        </VBtn>
      </div>
      <AssetSearch v-if="dialog === 'search'" :assets="portfolio.assets" @select="emit('asset', $event)" />
      <TradeForm
        v-else-if="dialog === 'trade'"
        v-model:ticker="ticker"
        :positions="portfolio.positions"
        :cash="portfolio.cash"
        :hidden="portfolio.hidden"
        @save="saveTrade"
      />
      <AssetDetails
        v-else-if="dialog === 'asset' && position"
        :position="position"
        :hidden="portfolio.hidden"
        @trade="dialog = 'trade'"
      />
      <p v-else-if="dialog === 'unavailable'">This asset is no longer available.</p>
      <template v-else-if="dialog === 'allocation'">
        <div v-for="segment in portfolio.segments" :key="segment.name" class="choice">
          <i :style="{ background: segment.color }"></i>{{ segment.name }} · {{ segment.share }}
          <strong>{{ portfolio.hidden ? '•••' : segment.value }}</strong>
        </div>
      </template>
      <template v-else-if="dialog === 'filter'">
        <button
          v-for="group in ['All', 'Stocks', 'ETFs', 'Crypto']"
          :key="group"
          class="choice"
          @click="selectFilter(group)"
        >
          {{ group }}<strong v-if="portfolio.filter === group">✓</strong>
        </button>
      </template>
      <template v-else-if="dialog === 'notifications'">
        <p>June 30, 2025</p>
        <p>Your June portfolio summary is ready. Download a CSV of your holdings to review the month.</p>
        <VBtn class="primary-btn" variant="flat" @click="exportHoldings">Download holdings</VBtn>
      </template>
      <template v-else-if="dialog === 'profile'">
        <div class="choice"><VAvatar class="person">{{ accountInitials }}</VAvatar>{{ accountName }}</div>
        <p>Personal demo portfolio · USD</p>
        <VBtn class="primary-btn" variant="flat" @click="togglePrivacy">
          {{ portfolio.hidden ? 'Show' : 'Hide' }} balances
        </VBtn>
      </template>
    </VCard>
  </VDialog>
</template>
