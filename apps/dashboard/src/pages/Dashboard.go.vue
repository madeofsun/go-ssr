<script setup lang="ts">
import { computed } from 'vue'
import { VAvatar, VBtn, VCard, VChip, VTable } from 'vuetify/components'
import AssetRows from '../components/AssetRows.go.vue'
import Comparison from '../components/Comparison.go.vue'
import type { Portfolio } from '../core/portfolio.go'

const p = defineProps<Portfolio>()
const emit$ = defineEmits<{
  menu: []
  navigate: [page: string, filter?: string]
  open: [dialog: 'profile' | 'search' | 'notifications' | 'trade' | 'allocation' | 'filter']
  asset: [symbol: string]
  range: [period: string]
  retryChart: []
  privacy: []
  compare: [symbol: string]
  clearComparison: []
  export: []
}>()
const pages = ['Overview', 'Holdings', 'Watchlist', 'Transactions']
const overview = computed(() => p.page === 'Overview')
const watching = computed(() => p.page === 'Watchlist')
const positions = computed(() => p.assets.filter((item) => item.units !== '0'))
const comparison = computed(() => p.positions.filter((item) => p.compared.includes(item.symbol)))
const visible = computed(() =>
  p.assets.filter(
    (item) =>
      (watching.value ? item.watched : item.units !== '0') && (p.filter === 'All' || item.group === p.filter),
  ),
)
</script>

<template>
  <div :class="['dashboard', { 'drawer-open': drawer, private: hidden }]">
    <button
      v-if="drawer"
      class="scrim"
      aria-label="Close navigation"
      @click="emit$('menu')"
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
          :class="['nav-item', { current: page === name }]"
          :aria-current="page === name ? 'page' : 'false'"
          @click="emit$('navigate', name)"
        >
          <i :class="['ico', name]"></i>{{ name }}
        </button>
      </nav>
      <div class="markets">
        <h3>Markets</h3>
        <div class="index"><span>S&amp;P 500</span><strong>6,204.95</strong><small>+0.52%</small></div>
        <div class="index"><span>Nasdaq</span><strong>20,369.73</strong><small>+0.47%</small></div>
        <div class="index">
          <span>Dow Jones</span><strong>44,094.77</strong><small class="red">−0.18%</small>
        </div>
      </div>
      <div class="contours"></div>
      <button class="profile" @click="emit$('open', 'profile')">
        <VAvatar class="person">JD</VAvatar>
        <span><b>Jamie Davis</b><small>Personal account</small></span
        ><i class="ico settings"></i>
      </button>
    </aside>
    <main>
      <header class="top">
        <VBtn
          variant="text"
          class="mobile-menu square"
          aria-label="Open navigation"
          @click="emit$('menu')"
          ><i class="ico menu"></i
        ></VBtn>
        <div>
          <h1>{{ page }}</h1>
          <p>June 30, 2025</p>
        </div>
        <div class="actions">
          <VBtn variant="text" class="search" aria-label="Search assets" @click="emit$('open', 'search')"
            ><i class="ico magnify"></i><span>Search assets</span><kbd>⌘ K</kbd></VBtn
          >
          <VBtn
            variant="text"
            class="square bell"
            aria-label="Notifications"
            @click="emit$('open', 'notifications')"
          >
            <i class="ico notify"></i><b v-if="unread"></b>
          </VBtn>
          <VBtn
            variant="flat"
            class="primary-btn"
            aria-label="Add transaction"
            @click="emit$('open', 'trade')"
            ><i class="ico plus"></i><span>Add transaction</span></VBtn
          >
        </div>
      </header>
      <section v-if="overview" class="summary" aria-label="Performance">
        <VCard variant="flat" class="panel balance">
          <div class="total-label">
            Total balance<button
              :aria-label="hidden ? 'Show balances' : 'Hide balances'"
              @click="emit$('privacy')"
            >
              <i :class="['ico', hidden ? 'reveal' : 'eye']"></i>
            </button>
          </div>
          <div class="balance-main">
            <h2>{{ hidden ? '••••••' : balance }}</h2>
          </div>
          <div v-if="trend" class="returns">
            <VChip class="change positive" variant="flat"><i class="ico up"></i>{{ trend.percent }}</VChip>
            <strong v-if="!hidden">{{ trend.gain }}</strong
            ><span>{{ trend.period }}</span>
          </div>
          <div class="periods" aria-label="Performance period">
            <button
              v-for="range in ranges"
              :key="range"
              :aria-pressed="selectedRange === range"
              @click="emit$('range', range)"
            >
              {{ range }}
            </button>
          </div>
          <div v-if="trend" class="chart">
            <div class="axis">
              <div v-for="tick in trend.ticks" :key="tick">
                <span>{{ hidden ? '•••' : tick }}</span>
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
                <path :d="trend.fill" fill="url(#wash)" />
                <path
                  :d="trend.path"
                  fill="none"
                  stroke="#069870"
                  stroke-width="2.6"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  vector-effect="non-scaling-stroke"
                />
              </svg>
              <span class="endpoint" :style="{ top: trend.end }"></span>
              <div class="dates">
                <span v-for="label in trend.dates" :key="label">{{ label }}</span>
              </div>
            </div>
          </div>
          <div v-else class="chart chart-missing">
            <p role="status">Performance chart unavailable for this period.</p>
            <button type="button" @click="emit$('retryChart')">Retry chart</button>
          </div>
        </VCard>
        <VCard variant="flat" class="panel allocation">
          <div class="section-title">
            <h2>Allocation</h2>
            <VBtn
              variant="text"
              class="small-icon"
              aria-label="Allocation details"
              @click="emit$('open', 'allocation')"
              ><i class="ico expand"></i
            ></VBtn>
          </div>
          <div class="ring" :style="{ background: donut }">
            <div>
              <strong>{{ positions.length }}</strong
              ><span>Assets</span>
            </div>
          </div>
          <div class="legend">
            <button
              v-for="segment in segments"
              :key="segment.name"
              @click="segment.name === 'Cash' ? emit$('open', 'allocation') : emit$('navigate', 'Holdings', segment.name)"
            >
              <i :style="{ background: segment.color }"></i><span>{{ segment.name }}</span
              ><strong>{{ segment.share }}</strong>
            </button>
          </div>
        </VCard>
      </section>
      <VCard v-if="page !== 'Transactions'" variant="flat" class="panel ledger">
        <div class="section-title ledger-top">
          <h2>
            {{ watching ? 'Watchlist' : 'Holdings' }}<span class="count">{{ visible.length }}</span>
          </h2>
          <div class="table-actions">
            <VBtn variant="text" class="filter" @click="emit$('open', 'filter')"
              ><i class="ico sliders"></i>{{ filter === 'All' ? 'Filter' : filter }}</VBtn
            >
            <VBtn variant="text" class="export" @click="emit$('export')"
              ><i class="ico download"></i>Export</VBtn
            >
          </div>
        </div>
        <Comparison
          v-if="comparison.length > 0"
          :items="comparison"
          :weekly="page === 'Holdings'"
          @remove="emit$('compare', $event)"
          @clear="emit$('clearComparison')"
        >
          <template v-for="position in comparison" #[position.symbol]="{ amount, down }">
            <small v-if="hidden">Position change · •••</small>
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
            :compared="compared"
            @open="emit$('asset', $event)"
            @compare="emit$('compare', $event)"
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
            <td>{{ hidden ? '•••' : asset.units }}</td>
            <td>
              <strong>{{ hidden ? '••••' : asset.value }}</strong>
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
      <VCard v-else variant="flat" class="panel ledger">
        <div class="section-title ledger-top">
          <h2>Transaction history</h2>
          <VBtn variant="text" class="export" @click="emit$('export')"
            ><i class="ico download"></i>Export</VBtn
          >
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
            <tr v-for="trade in trades" :key="trade.id" @click="emit$('asset', trade.symbol)">
              <td>
                <button class="asset">
                  <VAvatar :class="['token', trade.symbol]"><i></i></VAvatar><b>{{ trade.symbol }}</b>
                </button>
              </td>
              <td>{{ trade.date }}</td>
              <td>{{ trade.action }}</td>
              <td>{{ hidden ? '•••' : trade.units }}</td>
              <td>{{ trade.price }}</td>
              <td>{{ hidden ? '••••' : trade.total }}</td>
            </tr>
          </tbody>
        </VTable>
      </VCard>
      <footer>Verdant demo · Illustrative data, in USD</footer>
    </main>
  </div>
</template>
