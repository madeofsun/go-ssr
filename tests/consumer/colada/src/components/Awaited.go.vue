<script setup lang="ts">
import { onMounted } from 'vue'
import { useHead } from '@go-ssr/runtime/head'
import { load } from '../core/greeting.go'

const props = defineProps<{ target: string }>()
const label = await load(props.target)
useHead({
  title: props.target,
  meta: [{ name: 'description', content: 'Greeting ' + props.target }],
  link: [{ rel: 'canonical', href: '/' + props.target }],
})

onMounted(() => {
  document.body.dataset[props.target] = 'ready'
})
</script>

<template>
  <p>{{ label }}</p>
</template>
