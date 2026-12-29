<script setup lang="ts">
defineProps<{
  status: number
  statusText?: string
  message: string
}>()
</script>

<template>
  <main>
    <h1>{{ status }}</h1>
    <p>{{ message }}</p>
    <small v-if="statusText !== undefined">{{ statusText }}</small>
    <a href="/">Home</a>
  </main>
</template>
