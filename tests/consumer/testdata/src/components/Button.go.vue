<script setup lang="ts">
import { ref } from 'vue'

defineProps<{ label?: string }>()
const count = ref(0)
</script>

<template>
  <button @click="count++">{{ label ?? 'No label' }} {{ count }}</button>
</template>

<style>
button {
  color: teal;
}
</style>
