<script setup lang="ts">
defineProps<{
  status: number
  message: string
}>()
</script>

<template>
  <main class="portfolio-error">
    <strong>Verdant · {{ status }}</strong>
    <h1>{{ message }}</h1>
    <p v-if="status >= 500">We couldn’t load your portfolio. Try again in a moment.</p>
    <p v-else>Check the address or return to your portfolio.</p>
    <a v-if="status >= 500" href="">Try again</a>
    <a href="/">Go to Overview</a>
  </main>
</template>
