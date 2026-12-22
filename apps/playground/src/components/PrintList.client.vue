<script setup lang="ts">
defineProps<{ listTitle: string }>()

function printList() {
  window.print()
}
</script>

<template>
  <button type="button" :title="listTitle" @click="printList">Print list</button>
</template>
