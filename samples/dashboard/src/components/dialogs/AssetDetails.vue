<script setup lang="ts">
import { usePendingQueryUpdates } from '@go-ssr/platform-vue'
import { useQueryCache } from '@pinia/colada'
import { nextTick, ref } from 'vue'
import { VAvatar, VBtn } from 'vuetify/components'
import { updateWatchlist, type PortfolioSnapshot, type Position } from '../../core/portfolio.go'
import { money } from '../../utils/portfolioView'

const props = defineProps<{
  position: Position
  hidden: boolean
}>()

const emit = defineEmits<{
  trade: []
}>()
const cache = useQueryCache()
const updatePending = usePendingQueryUpdates()
const watchlist = updateWatchlist.useMutation()
const { error, isLoading } = watchlist
const refreshing = ref(false)
const refreshFailed = ref(false)

const refresh = async () => {
  refreshFailed.value = false
  refreshing.value = true
  const filter = { key: ['portfolio'] }
  try {
    await cache.invalidateQueries(filter)
    refreshFailed.value = cache.getEntries({ ...filter, active: true, status: 'error' }).length > 0
  } finally {
    refreshing.value = false
  }
}

const toggle = async () => {
  if (isLoading.value || refreshing.value || refreshFailed.value) return

  const { symbol, watched } = props.position
  try {
    await watchlist.mutateAsync({ symbol, watched: !watched })
  } catch {
    return
  }

  // Cache invalidation cannot reach a snapshot still held by the router.
  updatePending(query => {
    if (query.key[0] !== 'portfolio' || !query.data) return
    const snapshot = query.data as PortfolioSnapshot
    for (const items of [snapshot.positions, snapshot.assets]) {
      const match = items.find(item => item.symbol === symbol)
      if (match) match.watched = !watched
    }

    // A different tab may have changed membership before this save was acknowledged.
    // Revalidate the destination once its query has become active.
    void nextTick(() => cache.invalidateQueries({ key: query.key, active: true }))
  })
  await refresh()
}
</script>

<template>
  <div class="choice">
    <VAvatar :class="['token', position.symbol]"><i></i></VAvatar>
    {{ position.name }}<strong>{{ position.symbol }}</strong>
  </div>
  <div class="choice">Price<strong>{{ money(position.price) }}</strong></div>
  <div class="choice">Quantity<strong>{{ hidden ? '•••' : position.units }}</strong></div>
  <div class="choice">Market value<strong>{{ hidden ? '•••' : money(position.price * position.units) }}</strong></div>
  <VBtn variant="text" :disabled="isLoading || refreshing || refreshFailed" @click="toggle">
    <template v-if="isLoading">Saving watchlist…</template>
    <template v-else-if="refreshing">Refreshing watchlist…</template>
    <template v-else>{{ position.watched ? 'Remove from watchlist' : 'Add to watchlist' }}</template>
  </VBtn>
  <p v-if="error && !isLoading" role="alert">Could not save the watchlist. Try again.</p>
  <p v-if="refreshFailed" role="alert">
    Watchlist saved. <button type="button" @click="refresh">Retry refresh</button>
  </p>
  <VBtn class="primary-btn" variant="flat" @click="emit('trade')">Add transaction</VBtn>
</template>
