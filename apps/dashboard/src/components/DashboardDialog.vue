<script setup lang="ts">
import { storeToRefs } from "pinia";
import { computed } from "vue";
import { VAvatar, VBtn, VCard, VDialog } from "vuetify/components";
import { usePortfolioStore } from "../stores/portfolio.go";
import type { Position } from "../core/portfolio.go";
import type { Order } from "../core/portfolio.client";
import AssetDetails from "./dialogs/AssetDetails.vue";
import AssetSearch from "./dialogs/AssetSearch.vue";
import TradeForm from "./dialogs/TradeForm.vue";

const { model: portfolio } = storeToRefs(usePortfolioStore());
const dialog = defineModel<string>({ required: true });
const ticker = defineModel<string>("ticker", { required: true });
const emit = defineEmits<{
  asset: [symbol: string];
  trade: [order: Order];
  toggleWatch: [position: Position];
  filter: [group: string];
  privacy: [];
  exportHoldings: [];
}>();

const position = computed(() =>
  portfolio.value.positions.find((p) => p.symbol === ticker.value),
);
const titles: Record<string, string> = {
  trade: "Add transaction",
  asset: "Asset details",
  unavailable: "Asset details",
  filter: "Filter by type",
  allocation: "Asset allocation",
  notifications: "Notifications",
  profile: "Personal account",
  search: "Search assets",
};
</script>

<template>
  <VDialog
    :model-value="true"
    max-width="420"
    @update:model-value="dialog = ''"
  >
    <VCard class="popup">
      <div class="section-title">
        <h2>{{ titles[dialog] }}</h2>
        <VBtn
          variant="text"
          class="small-icon"
          aria-label="Close"
          @click="dialog = ''"
        >
          <i class="ico close"></i>
        </VBtn>
      </div>
      <AssetSearch
        v-if="dialog === 'search'"
        :assets="portfolio.assets"
        @select="emit('asset', $event)"
      />
      <TradeForm
        v-else-if="dialog === 'trade'"
        v-model:ticker="ticker"
        :positions="portfolio.positions"
        :cash="portfolio.cash"
        :hidden="portfolio.hidden"
        @save="
          emit('trade', $event);
          dialog = '';
        "
      />
      <AssetDetails
        v-else-if="dialog === 'asset' && position"
        :position="position"
        :hidden="portfolio.hidden"
        @toggle="emit('toggleWatch', position)"
        @trade="dialog = 'trade'"
      />
      <p v-else-if="dialog === 'unavailable'">
        This asset is no longer available.
      </p>
      <template v-else-if="dialog === 'allocation'">
        <div v-for="s in portfolio.segments" :key="s.name" class="choice">
          <i :style="{ background: s.color }"></i>{{ s.name }} · {{ s.share }}
          <strong>{{ portfolio.hidden ? "•••" : s.value }}</strong>
        </div>
      </template>
      <template v-else-if="dialog === 'filter'">
        <button
          v-for="group in ['All', 'Stocks', 'ETFs', 'Crypto']"
          :key="group"
          class="choice"
          @click="
            emit('filter', group);
            dialog = '';
          "
        >
          {{ group }}<strong v-if="portfolio.filter === group">✓</strong>
        </button>
      </template>
      <template v-else-if="dialog === 'notifications'">
        <p>June 30, 2025</p>
        <p>
          Your June portfolio summary is ready. Download a CSV of your holdings
          to review the month.
        </p>
        <VBtn
          class="primary-btn"
          variant="flat"
          @click="
            emit('exportHoldings');
            dialog = '';
          "
          >Download holdings</VBtn
        >
      </template>
      <template v-else-if="dialog === 'profile'">
        <div class="choice">
          <VAvatar class="person">JD</VAvatar>Jamie Davis
        </div>
        <p>Personal demo portfolio · USD</p>
        <VBtn
          class="primary-btn"
          variant="flat"
          @click="
            emit('privacy');
            dialog = '';
          "
        >
          {{ portfolio.hidden ? "Show" : "Hide" }} balances
        </VBtn>
      </template>
    </VCard>
  </VDialog>
</template>
