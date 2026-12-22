<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { VAvatar, VBtn, VCard, VDialog } from 'vuetify/components'
import Dashboard from './Dashboard.go.vue'
import { portfolio, money } from './data'
import { useSetupBoundary } from '@vue-go/runtime/setup'
import { Routine, type RoutineController } from '@vue-go/runtime/async'
import { loadDashboard, loadPerformance, type Portfolio, type Position, type Trade } from './portfolio.go'

useSetupBoundary()
const props = defineProps<{ initialState: Portfolio; syncURL?: boolean }>()
const model = ref({ ...props.initialState })
const holdings = ref(props.initialState.positions.map((p) => ({ ...p })))
const funds = ref(props.initialState.cash)
const watched = new Map<string, boolean>()
const quantities = new Map<string, number>()
const trades: Trade[] = []
let cashDelta = 0
let pending: RoutineController | undefined
const status = ref<'loading' | 'chart' | 'failed' | ''>('')
const dialog = ref('')
const query = ref('')
const ticker = ref(holdings.value[0]!.symbol)
const units = ref('')
const side = ref('Buy')
const error = ref('')
const position = computed(() => holdings.value.find((p) => p.symbol === ticker.value)!)
const results = computed(() =>
  model.value.assets.filter((a) =>
    (a.symbol + ' ' + a.name).toLowerCase().includes(query.value.toLowerCase().trim()),
  ),
)
const title: Record<string, string> = {
  trade: 'Add transaction',
  asset: 'Asset details',
  unavailable: 'Asset details',
  filter: 'Filter by type',
  allocation: 'Asset allocation',
  notifications: 'Notifications',
  profile: 'Personal account',
  search: 'Search assets',
}
let requestedRange = props.initialState.selectedRange
function refresh() {
  const m = model.value
  const updated = portfolio(holdings.value, funds.value, m.trades, m.selectedRange)
  model.value = {
    ...updated,
    trend: m.trend ? updated.trend : null,
    page: m.page,
    filter: m.filter,
    compared: m.compared,
    hidden: m.hidden,
    drawer: m.drawer,
    unread: m.unread,
  }
}
async function retryChart() {
  if (status.value) return
  const controller = Routine.createContext()
  pending = controller
  status.value = 'chart'
  try {
    const chart = await Routine.run(controller, loadPerformance, model.value.selectedRange)
    if (controller.cancelled) return
    model.value.trend = chart
    if (chart && trades.length) refresh()
  } catch (error) {
    if (!controller.cancelled) throw error
  } finally {
    if (!controller.cancelled) status.value = ''
  }
}
// The first render already has its data. Only navigation or a retry runs this loader.
async function reload() {
  pending?.cancel()
  const controller = Routine.createContext()
  pending = controller
  status.value = 'loading'
  const page = model.value.page
  const range = requestedRange
  try {
    const next = await Routine.run(controller, loadDashboard, { page, range })
    if (controller.cancelled) return
    if (!next) {
      throw new Error('Unexpected portfolio response')
    }
    // Reapply session-only actions to the latest service snapshot.
    holdings.value = next.positions.map((p) => ({
      ...p,
      units: Number((p.units + (quantities.get(p.symbol) ?? 0)).toFixed(6)),
      watched: watched.get(p.symbol) ?? p.watched,
    }))
    funds.value = Number((next.cash + cashDelta).toFixed(2))
    if (!holdings.value.some((p) => p.symbol === ticker.value)) {
      ticker.value = holdings.value[0]!.symbol
      dialog.value = ''
    }
    const { filter, hidden, drawer, unread, compared: selection } = model.value
    const compared = selection.filter((s) => next.positions.some((p) => p.symbol === s))
    model.value = { ...next, filter, compared, hidden, drawer, unread, trades: [...trades, ...next.trades] }
    if (compared.length !== selection.length) updateURL(true)
    if (trades.length) refresh()
    else for (const asset of model.value.assets) asset.watched = watched.get(asset.symbol) ?? asset.watched
    status.value = ''
  } catch {
    if (!controller.cancelled) status.value = 'failed'
  }
}
function action(kind: string, value = '') {
  const m = model.value
  if (kind === 'menu') {
    m.drawer = !m.drawer
    return
  }
  m.drawer = false
  dialog.value = ''
  switch (kind) {
    case 'retryChart':
      void retryChart()
      break
    case 'page':
      m.page = value
      m.filter = 'All'
      updateURL()
      void reload()
      break
    case 'range':
      requestedRange = value
      updateURL()
      void reload()
      break
    case 'privacy':
      m.hidden = !m.hidden
      updateURL()
      break
    case 'filterBy':
      m.filter = value
      updateURL()
      break
    case 'compare':
      if (m.compared.includes(value)) m.compared = m.compared.filter((s) => s !== value)
      else if (m.compared.length < 3) m.compared = [...m.compared, value]
      updateURL()
      break
    case 'clearComparison':
      m.compared = []
      updateURL()
      break
    case 'segment':
      if (value === 'Cash') {
        dialog.value = 'allocation'
        break
      }
      m.page = 'Holdings'
      m.filter = value
      updateURL()
      void reload()
      break
    case 'export':
      download()
      break
    case 'asset':
      // A historical trade can outlive the corresponding quote. Keep the
      // current trade selection valid when that symbol has disappeared.
      if (holdings.value.some((p) => p.symbol === value)) {
        ticker.value = value
        dialog.value = 'asset'
      } else dialog.value = 'unavailable'
      break
    default:
      if (kind === 'search') query.value = ''
      if (kind === 'notifications') m.unread = false
      if (kind === 'trade') {
        side.value = 'Buy'
        units.value = ''
        error.value = ''
      }
      dialog.value = kind
  }
}
// Keep SSR pages addressable. The client-only demo stays on its entry URL.
function updateURL(replace = false) {
  if (!props.syncURL) return
  const m = model.value
  const url = new URL(m.page === 'Overview' ? '/' : '/' + m.page.toLowerCase(), location.origin)
  if (requestedRange !== '6M') url.searchParams.set('range', requestedRange)
  if (m.filter !== 'All') url.searchParams.set('filter', m.filter)
  if (m.compared.length) url.searchParams.set('compare', m.compared.join(','))
  if (m.hidden) url.searchParams.set('hidden', '1')
  if (url.href === location.href) return
  if (replace) history.replaceState(null, '', url)
  else history.pushState(null, '', url)
}
function restoreURL() {
  const url = new URL(location.href)
  const path = url.pathname.slice(1)
  const page = path ? path.charAt(0).toUpperCase() + path.slice(1) : 'Overview'
  const range = url.searchParams.get('range') ?? '6M'
  const reloadData = page !== model.value.page || range !== requestedRange
  requestedRange = model.value.ranges.includes(range) ? range : '6M'
  const symbols = url.searchParams.get('compare')?.split(',') ?? []
  const compared = symbols.filter((s) => model.value.positions.some((p) => p.symbol === s))
  Object.assign(model.value, {
    page,
    compared,
    filter: url.searchParams.get('filter') ?? 'All',
    hidden: url.searchParams.get('hidden') === '1',
    drawer: false,
  })
  dialog.value = ''
  if (symbols.length !== compared.length) updateURL(true)
  if (reloadData) void reload()
}
function record() {
  const p = position.value
  const n = Number(units.value)
  const amount = Math.round(n * p.price * 100) / 100
  if (!Number.isFinite(n) || n <= 0 || amount < 0.01 || n !== Number(n.toFixed(6))) {
    error.value = 'Enter a positive quantity with up to 6 decimal places, worth at least $0.01.'
    return
  }
  if (side.value === 'Buy' && amount > funds.value) {
    error.value = 'Not enough cash for this purchase.'
    return
  }
  if (side.value === 'Sell' && n > p.units) {
    error.value = 'You cannot sell more than you hold.'
    return
  }
  const sign = side.value === 'Buy' ? 1 : -1
  p.units = Number((p.units + sign * n).toFixed(6))
  funds.value = Number((funds.value - sign * amount).toFixed(2))
  quantities.set(p.symbol, (quantities.get(p.symbol) ?? 0) + sign * n)
  cashDelta -= sign * amount
  const m = model.value
  const trade = {
    id: 'local-' + trades.length,
    symbol: p.symbol,
    date: 'Jun 30, 2025',
    action: side.value,
    units: String(n),
    price: money(p.price),
    total: money(amount),
  }
  trades.unshift(trade)
  m.trades = [trade, ...m.trades]
  refresh()
  action('page', 'Transactions')
}
function toggle(p: Position) {
  p.watched = !p.watched
  watched.set(p.symbol, p.watched)
  const asset = model.value.assets.find((a) => a.symbol === p.symbol)
  if (asset) asset.watched = p.watched
}
function downloadHoldings() {
  action('page', 'Holdings')
  download()
}
function download() {
  const m = model.value
  const rows =
    m.page === 'Transactions'
      ? [
          ['Asset', 'Date', 'Action', 'Quantity', 'Price', 'Amount'],
          ...m.trades.map((t) => [t.symbol, t.date, t.action, t.units, t.price, t.total]),
        ]
      : [
          ['Asset', 'Name', 'Price', 'Quantity', 'Market value', 'Day change'],
          ...m.assets
            .filter(
              (a) =>
                (m.page === 'Watchlist' ? a.watched : a.units !== '0') &&
                (m.filter === 'All' || a.group === m.filter),
            )
            .map((a) => [a.symbol, a.name, a.price, a.units, a.value, a.change]),
        ]
  const csv = rows.map((row) => row.map((v) => '"' + v.replaceAll('"', '""') + '"').join(',')).join('\r\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
  link.download = 'verdant-' + m.page.toLowerCase() + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
function keys(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    action('search')
  }
  if (e.key === 'Escape') model.value.drawer = false
}
// The tooltip is updated directly on pointer movement. Invalidate that
// cached value even if the pointer stays still during a refresh.
let hovered: HTMLElement | undefined
watch([() => model.value.hidden, () => model.value.trend], () => {
  if (hovered) delete hovered.dataset.value
  hovered = undefined
})
function hover(event: PointerEvent) {
  const chart = (event.target as Element).closest<HTMLElement>('.plot')
  if (!chart || model.value.hidden) return
  const rect = chart.getBoundingClientRect()
  const fraction = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
  const data = model.value.trend
  if (!data) return
  hovered = chart
  const price = data.samples[Math.round(fraction * (data.samples.length - 1))]!
  chart.style.setProperty('--cursor', fraction * 100 + '%')
  chart.style.setProperty(
    '--tip',
    Math.min(1 - 54 / rect.width, Math.max(54 / rect.width, fraction)) * 100 + '%',
  )
  chart.dataset.value = money(price)
}
onMounted(() => {
  window.addEventListener('keydown', keys)
  if (props.syncURL) window.addEventListener('popstate', restoreURL)
})
onUnmounted(() => {
  pending?.cancel()
  window.removeEventListener('keydown', keys)
  window.removeEventListener('popstate', restoreURL)
})
</script>

<template>
  <div :data-refresh="status || undefined" @pointermove="hover">
    <Dashboard v-bind="model" @action="action" />
    <div v-if="status" class="data-status" role="status">
      <template v-if="status === 'failed'">
        Refresh failed. Showing previous data. <button @click="reload">Retry</button>
      </template>
      <template v-else-if="status === 'chart'">Refreshing chart…</template>
      <template v-else>Refreshing portfolio…</template>
    </div>
    <VDialog v-if="dialog" :model-value="true" max-width="420" @update:model-value="dialog = ''">
      <VCard class="popup">
        <div class="section-title">
          <h2>{{ title[dialog] }}</h2>
          <VBtn variant="text" class="small-icon" aria-label="Close" @click="dialog = ''"
            ><i class="ico close"></i
          ></VBtn>
        </div>
        <template v-if="dialog === 'search'">
          <input v-model="query" autofocus aria-label="Asset search" placeholder="Search by name or symbol" />
          <button v-for="a in results" :key="a.symbol" class="choice" @click="action('asset', a.symbol)">
            <VAvatar :class="['token', a.symbol]"><i></i></VAvatar>{{ a.name }}<small>{{ a.symbol }}</small>
          </button>
          <p v-if="!results.length">No matching assets.</p>
        </template>
        <template v-else-if="dialog === 'trade'">
          <form @submit.prevent="record">
            <label
              >Transaction type<select v-model="side">
                <option>Buy</option>
                <option>Sell</option>
              </select></label
            >
            <label
              >Asset<select v-model="ticker">
                <option v-for="p in holdings" :key="p.symbol" :value="p.symbol">
                  {{ p.symbol }} · {{ p.name }}
                </option>
              </select></label
            >
            <label
              >Quantity<input v-model="units" type="number" step="any" min="0" placeholder="0.00" required
            /></label>
            <p v-if="model.hidden">Balances hidden</p>
            <p v-else>
              {{
                side === 'Buy' ? 'Available cash · ' + money(funds) : 'Available units · ' + position.units
              }}
            </p>
            <div class="choice">
              Total<strong>{{ money(Number(units) * position.price) }}</strong>
            </div>
            <p v-if="error" role="alert">{{ error }}</p>
            <VBtn type="submit" class="primary-btn" variant="flat">Save transaction</VBtn>
            <small>Simulated trades last until you reload this page.</small>
          </form>
        </template>
        <p v-else-if="dialog === 'unavailable'">This asset is no longer available.</p>
        <template v-else-if="dialog === 'asset'">
          <div class="choice">
            <VAvatar :class="['token', ticker]"><i></i></VAvatar>{{ position.name
            }}<strong>{{ ticker }}</strong>
          </div>
          <div class="choice">
            Price<strong>{{ money(position.price) }}</strong>
          </div>
          <div class="choice">
            Quantity<strong>{{ model.hidden ? '•••' : position.units }}</strong>
          </div>
          <div class="choice">
            Market value<strong>{{ model.hidden ? '•••' : money(position.price * position.units) }}</strong>
          </div>
          <VBtn variant="text" @click="toggle(position)">{{
            position.watched ? 'Remove from watchlist' : 'Add to watchlist'
          }}</VBtn>
          <VBtn class="primary-btn" variant="flat" @click="action('trade')">Add transaction</VBtn>
        </template>
        <template v-else-if="dialog === 'allocation'">
          <div v-for="s in model.segments" :key="s.name" class="choice">
            <i :style="{ background: s.color }"></i>{{ s.name }} · {{ s.share
            }}<strong>{{ model.hidden ? '•••' : s.value }}</strong>
          </div>
        </template>
        <template v-else-if="dialog === 'filter'">
          <button
            v-for="group in ['All', 'Stocks', 'ETFs', 'Crypto']"
            :key="group"
            class="choice"
            @click="action('filterBy', group)"
          >
            {{ group }}<strong v-if="model.filter === group">✓</strong>
          </button>
        </template>
        <template v-else-if="dialog === 'notifications'">
          <p>June 30, 2025</p>
          <p>Your June portfolio summary is ready. Download a CSV of your holdings to review the month.</p>
          <VBtn class="primary-btn" variant="flat" @click="downloadHoldings">Download holdings</VBtn>
        </template>
        <template v-else>
          <div class="choice"><VAvatar class="person">JD</VAvatar>Jamie Davis</div>
          <p>Personal demo portfolio · USD</p>
          <VBtn class="primary-btn" variant="flat" @click="action('privacy')"
            >{{ model.hidden ? 'Show' : 'Hide' }} balances</VBtn
          >
        </template>
      </VCard>
    </VDialog>
  </div>
</template>
