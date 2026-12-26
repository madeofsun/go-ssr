<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import { greeting } from '../core/greeting.go'
import Wrap from '../components/Wrap.go.vue'

definePage({ name: 'greeting', props: true })

const props = defineProps<{ target: string }>()
const { data: label } = useQuery(() => greeting(props.target))
</script>

<template>
  <Wrap v-if="label !== undefined" :label="label" />
</template>
