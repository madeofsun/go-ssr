<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import ClientOnly from '@go-ssr/runtime/ClientOnly.go.vue'
import Wrap from '../components/Wrap.go.vue'

const Editor = defineAsyncComponent(() => import('../components/Editor.vue'))
</script>

<template>
  <Wrap label="Hello" id="greet" title="Greeting" />
  <ClientOnly when="visible">
    <Editor />
    <template #fallback><p>Loading editor</p></template>
  </ClientOnly>
</template>
