<script setup lang="ts">
import Dashboard from './pages/Dashboard.go.vue'
import type { Portfolio } from './core/portfolio.go'

defineProps<{ model: Portfolio; status: string }>()
defineEmits<{ action: [kind: string, value?: string]; retry: [] }>()
</script>

<template>
  <div :data-refresh="status !== '' ? status : undefined">
    <Dashboard v-bind="model" @action="(kind, value) => $emit('action', kind, value)" />
    <div v-if="status !== ''" class="data-status" role="status">
      <template v-if="status === 'failed'">
        Refresh failed. Showing previous data. <button @click="$emit('retry')">Retry</button>
      </template>
      <template v-else-if="status === 'chart'">Refreshing chart…</template>
      <template v-else>Refreshing portfolio…</template>
    </div>
    <slot v-if="$slots.dialog" name="dialog" />
  </div>
</template>
