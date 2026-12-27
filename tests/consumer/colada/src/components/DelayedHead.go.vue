<script setup lang="ts">
import { useHead } from '@go-ssr/runtime/head'
import { load } from '../core/greeting.go'

const title = await load('title')
const description = await load('description')
useHead({
  title,
  meta: [{ name: 'description', content: description }],
  link: [{ rel: 'canonical', href: '/early' }],
})
</script>

<template>
  <p>{{ title }} {{ description }}</p>
</template>
