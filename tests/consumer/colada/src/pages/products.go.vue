<script setup lang="ts">
import { Page } from '@go-ssr/platform-vue'
import catalog from '../loaders/catalog.go'

definePage({ name: 'catalog', meta: { loader: catalog } })
</script>

<template>
  <section><Page /></section>
</template>
