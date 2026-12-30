<script setup lang="ts">
import { ref } from 'vue'

const { label, ...attrs } = defineProps<{
  label?: string
  id?: string
  title?: string
}>()
const count = ref(0)
</script>

<template>
  <button v-bind="attrs" @click="count++">{{ label ?? 'No label' }} {{ count }}</button>
</template>

<style>
button {
  color: teal;
}
</style>
