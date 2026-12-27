<script setup lang="ts">
import { RouterView } from 'vue-router'
import catalog from '../loaders/catalog.go'

definePage({ name: 'catalog', meta: { loader: catalog } })
</script>

<template>
  <section><RouterView /></section>
</template>
