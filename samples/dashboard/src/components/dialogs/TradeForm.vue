<script setup lang="ts">
import { computed, ref } from 'vue'
import { VBtn } from 'vuetify/components'
import type { Position } from '../../core/portfolio.go'
import { quote, type Order, type Side } from '../../core/portfolio.client'
import { money } from '../../utils/portfolioView'

const props = defineProps<{
  positions: Position[]
  cash: number
  hidden: boolean
}>()

const ticker = defineModel<string>('ticker', { required: true })
const emit = defineEmits<{ save: [order: Order] }>()

const side = ref<Side>('Buy')
const units = ref<number | ''>('')
const submitted = ref(false)
const position = computed(() => props.positions.find(item => item.symbol === ticker.value))
const result = computed(() => position.value && quote(position.value, side.value, Number(units.value), props.cash))

const save = () => {
  submitted.value = true
  if (result.value?.order) emit('save', result.value.order)
}
</script>

<template>
  <form v-if="position && result" @submit.prevent="save">
    <label>
      Transaction type
      <select v-model="side">
        <option>Buy</option>
        <option>Sell</option>
      </select>
    </label>
    <label>
      Asset
      <select v-model="ticker">
        <option v-for="option in positions" :key="option.symbol" :value="option.symbol">
          {{ option.symbol }} · {{ option.name }}
        </option>
      </select>
    </label>
    <label>
      Quantity
      <input v-model="units" type="number" step="any" min="0" placeholder="0.00" required />
    </label>
    <p v-if="hidden">Balances hidden</p>
    <p v-else-if="side === 'Buy'">Available cash · {{ money(cash) }}</p>
    <p v-else>Available units · {{ position.units }}</p>
    <div class="choice">Total<strong>{{ money(result.amount) }}</strong></div>
    <p v-if="submitted && result.error" role="alert">{{ result.error }}</p>
    <VBtn type="submit" class="primary-btn" variant="flat">Save transaction</VBtn>
    <small>Simulated trades last until you reload this page.</small>
  </form>
</template>
