<script setup lang="ts">
import { usePluginServices } from '@go-ssr/platform-vue'
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { VAvatar, VBtn as DashboardButton } from 'vuetify/components'
import ClientOnly from '@go-ssr/runtime/ClientOnly.go.vue'
import { usePortfolioStore } from '../stores/portfolio.go'
import type { Order } from '../core/portfolio.client'
import { provideDashboardActions } from '../composables/useDashboardActions.client'
import { usePortfolio } from '../composables/usePortfolio.client'
import { useNavigation } from '../composables/useNavigation.client'
import { useChartTooltip } from '../composables/useChartTooltip.client'
import { download } from '../utils/dashboard.client'

const { accountName, accountInitials } = usePluginServices()

const DashboardDialog = defineAsyncComponent(() => import('../components/DashboardDialog.vue'))

const portfolio = usePortfolioStore()
const { model } = storeToRefs(portfolio)
const pages = ['Overview', 'Holdings', 'Watchlist', 'Transactions']
const navigationStatus = ref('')
const refreshingChart = ref(false)
const status = computed(() => (refreshingChart.value ? 'chart' : navigationStatus.value))
const loader = ref('')
const dialog = ref('')

const account = usePortfolio(navigationStatus, refreshingChart)
const nav = useNavigation(navigationStatus, dialog)
const hover = useChartTooltip()
const ticker = ref(portfolio.model.positions[0]!.symbol)

const open = $clientOnly((name: string) => {
  portfolio.model.drawer = false
  if (name === 'notifications') portfolio.model.unread = false
  dialog.value = name
})

const openAsset = $clientOnly((symbol: string) => {
  if (!portfolio.model.positions.some(p => p.symbol === symbol)) return open('unavailable')
  ticker.value = symbol
  open('asset')
})

const actions = provideDashboardActions({
  visit: nav.visit,
  selectRange: nav.selectRange,
  togglePrivacy: nav.togglePrivacy,
  compare: nav.compare,
  clearComparison: nav.clearComparison,
  open,
  openAsset,
  retryChart: account.retryChart,
  exportCurrent: () => download(portfolio),
})

const trade = $clientOnly((order: Order) => {
  account.record(order)
  return nav.visit('Transactions')
})

const exportHoldings = $clientOnly(() => {
  return nav.visit('Holdings', 'All', () => download(portfolio))
})

const keys = $clientOnly((event: KeyboardEvent) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    open('search')
  }

  if (event.key === 'Escape') {
    portfolio.model.drawer = false
    dialog.value = ''
  }
})

onMounted(() => {
  window.addEventListener('keydown', keys)

  // Hold only the message. Data, controls and failures follow the live request.
  const minimumVisibleMs = 350
  let visibleUntilMs = 0
  watch(status, (current, _, onCleanup) => {
    if (current === 'failed') {
      loader.value = ''
      return
    }
    if (current) {
      loader.value = current
      visibleUntilMs = performance.now() + minimumVisibleMs
      return
    }

    const remainingMs = visibleUntilMs - performance.now()
    if (remainingMs <= 0) {
      loader.value = ''
      return
    }
    const timer = window.setTimeout(() => {
      loader.value = ''
    }, remainingMs)
    onCleanup(() => window.clearTimeout(timer))
  })

  watch(
    () => portfolio.model.positions,
    positions => {
      if (positions.some(p => p.symbol === ticker.value)) return
      ticker.value = positions[0]!.symbol
      if (dialog.value === 'asset' || dialog.value === 'trade') dialog.value = ''
    },
  )
})
onUnmounted(() => {
  window.removeEventListener('keydown', keys)
})
</script>

<template>
  <div :data-refresh="status !== '' ? status : undefined" @pointermove="hover">
    <div :class="['dashboard', { 'drawer-open': model.drawer, private: model.hidden }]">
      <button
        v-if="model.drawer"
        class="scrim"
        aria-label="Close navigation"
        @click="model.drawer = !model.drawer"
      ></button>
      <aside class="rail">
        <div class="brand">
          <svg viewBox="0 0 36 36" width="36" height="36" aria-hidden="true">
            <path d="M1 6h9l9 18-4 8z" fill="#52c69d" />
            <path d="M13 6h8l3 6-4 8z" fill="#a2e8a4" />
            <path d="M26 6h9L22 32h-9z" fill="#c6f796" /></svg
          >Verdant
        </div>
        <nav aria-label="Portfolio">
          <button
            v-for="name in pages"
            :key="name"
            :class="['nav-item', { current: model.page === name }]"
            :aria-current="model.page === name ? 'page' : 'false'"
            @click="actions.visit(name)"
          >
            <i :class="['ico', name]"></i>{{ name }}
          </button>
        </nav>
        <div class="markets">
          <h3>Markets</h3>
          <div class="index"><span>S&amp;P 500</span><strong>6,204.95</strong><small>+0.52%</small></div>
          <div class="index"><span>Nasdaq</span><strong>20,369.73</strong><small>+0.47%</small></div>
          <div class="index"><span>Dow Jones</span><strong>44,094.77</strong><small class="red">−0.18%</small></div>
        </div>
        <div class="contours"></div>
        <button class="profile" @click="open('profile')">
          <VAvatar class="person">{{ accountInitials }}</VAvatar>
          <span><b>{{ accountName }}</b><small>Personal account</small></span
          ><i class="ico settings"></i>
        </button>
      </aside>
      <main>
        <header class="top">
          <DashboardButton
            variant="text"
            class="mobile-menu square"
            aria-label="Open navigation"
            @click="model.drawer = !model.drawer"
            ><i class="ico menu"></i
          ></DashboardButton>
          <div>
            <h1>{{ model.page }}</h1>
            <p>June 30, 2025</p>
          </div>
          <div class="actions">
            <DashboardButton variant="text" class="search" aria-label="Search assets" @click="open('search')"
              ><i class="ico magnify"></i><span>Search assets</span><kbd>⌘ K</kbd></DashboardButton
            >
            <DashboardButton
              variant="text"
              class="square bell"
              aria-label="Notifications"
              @click="open('notifications')"
            >
              <i class="ico notify"></i><b v-if="model.unread"></b>
            </DashboardButton>
            <DashboardButton variant="flat" class="primary-btn" aria-label="Add transaction" @click="open('trade')"
              ><i class="ico plus"></i><span>Add transaction</span></DashboardButton
            >
          </div>
        </header>
        <slot />
        <footer>Verdant demo · Illustrative data, in USD</footer>
      </main>
    </div>
    <Transition name="refresh">
      <div v-if="loader !== '' || navigationStatus === 'failed'" class="data-status" role="status">
        <template v-if="navigationStatus === 'failed'">
          Refresh failed. Showing previous data. <button @click="nav.reload">Retry</button>
        </template>
        <template v-else-if="loader === 'loading'">Refreshing portfolio…</template>
        <div v-if="loader === 'chart'">Refreshing chart…</div>
      </div>
    </Transition>
    <ClientOnly v-if="dialog !== ''">
      <DashboardDialog
        v-model="dialog"
        v-model:ticker="ticker"
        @asset="openAsset"
        @filter="nav.filterBy"
        @privacy="nav.togglePrivacy"
        @export-holdings="exportHoldings"
        @trade="trade"
      />
      <template #fallback>
        <div class="data-status" role="status">Loading dialog…</div>
      </template>
      <template #error>
        <div class="data-status" role="alert">
          Could not load the dialog. <button type="button" @click="dialog = ''">Dismiss</button>
        </div>
      </template>
    </ClientOnly>
  </div>
</template>
