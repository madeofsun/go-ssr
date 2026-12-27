<script setup lang="ts">
import { onMounted, ref } from 'vue'
const count = ref(1)
onMounted(() => {
  document.body.dataset.counterMounted = 'true'
})
</script>

<template>
  <button type="button" @click="count++">{{ count }}</button>
</template>
