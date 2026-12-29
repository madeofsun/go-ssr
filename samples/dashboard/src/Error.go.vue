<script setup lang="ts">
defineProps<{
  statusCode: number
  statusMessage: string
}>()
</script>

<template>
  <main class="portfolio-error">
    <strong>Verdant · {{ statusCode }}</strong>
    <h1>{{ statusMessage }}</h1>
    <p v-if="statusCode >= 500">We couldn’t load your portfolio. Try again in a moment.</p>
    <p v-else>Check the address or return to your portfolio.</p>
    <a v-if="statusCode >= 500" href="">Try again</a>
    <a href="/">Go to Overview</a>
  </main>
</template>
