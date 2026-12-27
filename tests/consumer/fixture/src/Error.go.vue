<script setup lang="ts">
defineProps<{
  statusCode: number
  statusMessage: string
}>()
</script>

<template>
  <main>
    <h1>{{ statusCode }}</h1>
    <p>{{ statusMessage }}</p>
    <a href="/">Home</a>
  </main>
</template>
