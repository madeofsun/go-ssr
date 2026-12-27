<script setup lang="ts">
import { onMounted } from 'vue'
import { useSuspenseQuery as read } from '@go-ssr/platform-vue/colada'
import { greeting } from '../core/greeting.go'
import QueryStatus from './QueryStatus.go.vue'

const props = defineProps<{ target: string }>()
const { data, error, asyncStatus, isPending, isLoading } = await read(() => greeting(props.target))
onMounted(() => {
  document.body.dataset.queryReady = props.target
})
</script>

<template>
  <p v-if="error">{{ error.message }}</p>
  <p v-else-if="!isPending && !isLoading">{{ data }} is {{ asyncStatus }}</p>
  <QueryStatus :target="props.target" />
</template>
