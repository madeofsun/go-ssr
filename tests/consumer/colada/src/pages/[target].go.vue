<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import { greeting } from '../core/greeting.go'
import QueryDetails from '../components/QueryDetails.go.vue'
import Wrap from '../components/Wrap.go.vue'

definePage({ name: 'greeting', props: true })

const props = defineProps<{ target: string }>()
const { data: label, status } = useQuery(() => greeting(props.target))
</script>

<template>
  <Wrap v-if="label !== undefined" :label="label" />
  <p v-else-if="status === 'error'">Greeting unavailable</p>
  <Suspense>
    <QueryDetails :target="props.target" />
  </Suspense>
</template>
