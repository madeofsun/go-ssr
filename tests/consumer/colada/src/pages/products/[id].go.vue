<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import { greeting } from '../../core/greeting.go'
import product from '../../loaders/product.go'

definePage({ name: 'product', props: true, meta: { loader: product } })

const props = defineProps<{ id: string }>()
const { data } = useQuery(() => greeting(props.id))
</script>

<template>
  <p>{{ data }}</p>
</template>
