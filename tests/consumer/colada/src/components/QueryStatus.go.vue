<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import { greeting } from '../core/greeting.go'

const props = defineProps<{ target: string }>()
const { status } = useQuery(() => greeting(props.target))
</script>

<template>
  <p>Query status {{ status }}</p>
</template>
