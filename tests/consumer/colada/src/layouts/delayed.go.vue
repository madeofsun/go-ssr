<script setup lang="ts">
import { load } from '../core/greeting.go'

const label = await load('layout')
</script>

<template>
  <section>
    <h1>{{ label }}</h1>
    <slot />
  </section>
</template>
