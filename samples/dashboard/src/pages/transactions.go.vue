<script setup lang="ts">
import { usePortfolioLoader } from '../loaders/portfolio.go'
import { storeToRefs } from 'pinia'
import { VAvatar, VBtn, VCard, VTable } from 'vuetify/components'
import { useDashboardActions } from '../composables/useDashboardActions.client'
import { usePortfolioStore } from '../stores/portfolio.go'

defineOptions({ inheritAttrs: false })
definePage({ name: 'Transactions', meta: { layout: 'dashboard', loaders: [usePortfolioLoader] } })

const portfolio = usePortfolioStore()
const { model } = storeToRefs(portfolio)
const actions = useDashboardActions()
</script>

<template>
  <VCard variant="flat" class="panel ledger">
    <div class="section-title ledger-top">
      <h2>Transaction history</h2>
      <VBtn variant="text" class="export" @click="actions.exportCurrent()"><i class="ico download"></i>Export</VBtn>
    </div>
    <VTable class="holdings activity">
      <thead>
        <tr>
          <th>Asset</th>
          <th>Date</th>
          <th>Action</th>
          <th>Quantity</th>
          <th>Price</th>
          <th>Amount</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="trade in model.trades" :key="trade.id" @click="actions.openAsset(trade.symbol)">
          <td>
            <button class="asset">
              <VAvatar :class="['token', trade.symbol]"><i></i></VAvatar><b>{{ trade.symbol }}</b>
            </button>
          </td>
          <td>{{ trade.date }}</td>
          <td>{{ trade.action }}</td>
          <td>{{ model.hidden ? '•••' : trade.units }}</td>
          <td>{{ trade.price }}</td>
          <td>{{ model.hidden ? '••••' : trade.total }}</td>
        </tr>
      </tbody>
    </VTable>
  </VCard>
</template>
