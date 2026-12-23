<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { VAvatar, VBtn, VCard, VChip, VTable } from 'vuetify/components'
import AssetRows from './AssetRows.go.vue'
import Comparison from './Comparison.go.vue'
import { usePortfolioStore } from '../stores/portfolio.go'

defineOptions({ inheritAttrs: false })
defineProps<{ title: string; weekly: boolean }>()
const portfolio = usePortfolioStore()
const { model, visible, comparison } = storeToRefs(portfolio)
const emit = defineEmits<{
  open: [dialog: 'filter']
  asset: [symbol: string]
  compare: [symbol: string]
  clearComparison: []
  export: []
}>()
</script>

<template>
  <VCard variant="flat" class="panel ledger">
    <div class="section-title ledger-top">
      <h2>
        {{ title }}<span class="count">{{ visible.length }}</span>
      </h2>
      <div class="table-actions">
        <VBtn variant="text" class="filter" @click="emit('open', 'filter')"
          ><i class="ico sliders"></i>{{ model.filter === 'All' ? 'Filter' : model.filter }}</VBtn
        >
        <VBtn variant="text" class="export" @click="emit('export')"
          ><i class="ico download"></i>Export</VBtn
        >
      </div>
    </div>
    <Comparison
      v-if="comparison.length > 0"
      :items="comparison"
      :weekly="weekly"
      @remove="emit('compare', $event)"
      @clear="emit('clearComparison')"
    >
      <template v-for="position in comparison" #[position.symbol]="{ amount, down }">
        <small v-if="model.hidden">Position change · •••</small>
        <small v-else-if="position.units === 0">No position</small>
        <small v-else :class="{ red: down }">Position change · {{ amount }}</small>
      </template>
    </Comparison>
    <VTable class="holdings">
      <thead>
        <tr>
          <th>Asset</th>
          <th>Price</th>
          <th>Day change</th>
          <th>Quantity</th>
          <th>Market value</th>
          <th>Last 7 days</th>
          <th>Compare</th>
        </tr>
      </thead>
      <AssetRows
        v-slot="{ asset, selected }"
        :items="visible"
        @open="emit('asset', $event)"
        @compare="emit('compare', $event)"
      >
        <td>
          <button :class="['asset', { selected }]">
            <VAvatar :class="['token', asset.symbol]"><i></i></VAvatar>
            <span
              ><b>{{ asset.symbol }}</b
              ><small>{{ asset.name }}</small></span
            >
          </button>
        </td>
        <td>{{ asset.price }}</td>
        <td>
          <VChip :class="['change', asset.down ? 'negative' : 'positive']" variant="flat"
            ><i :class="['ico', asset.down ? 'down' : 'up']"></i>{{ asset.change }}</VChip
          >
        </td>
        <td>{{ model.hidden ? '•••' : asset.units }}</td>
        <td>
          <strong>{{ model.hidden ? '••••' : asset.value }}</strong>
        </td>
        <td>
          <svg :class="['spark', { loss: asset.down }]" viewBox="0 0 106 32" aria-hidden="true">
            <path :d="asset.spark" />
          </svg>
        </td>
      </AssetRows>
    </VTable>
    <p v-if="visible.length === 0" class="empty">
      No assets match this view. Try another filter or star an asset in search.
    </p>
  </VCard>
</template>
