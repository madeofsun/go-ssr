<script setup lang="ts">
import { VAvatar, VBtn } from 'vuetify/components'
import type { Position } from '../../core/portfolio.go'
import { money } from '../../utils/portfolioView'

defineProps<{
  position: Position
  hidden: boolean
}>()

const emit = defineEmits<{
  toggle: []
  trade: []
}>()
</script>

<template>
  <div class="choice">
    <VAvatar :class="['token', position.symbol]"><i></i></VAvatar>
    {{ position.name }}<strong>{{ position.symbol }}</strong>
  </div>
  <div class="choice">Price<strong>{{ money(position.price) }}</strong></div>
  <div class="choice">Quantity<strong>{{ hidden ? '•••' : position.units }}</strong></div>
  <div class="choice">Market value<strong>{{ hidden ? '•••' : money(position.price * position.units) }}</strong></div>
  <VBtn variant="text" @click="emit('toggle')">
    {{ position.watched ? 'Remove from watchlist' : 'Add to watchlist' }}
  </VBtn>
  <VBtn class="primary-btn" variant="flat" @click="emit('trade')">Add transaction</VBtn>
</template>
