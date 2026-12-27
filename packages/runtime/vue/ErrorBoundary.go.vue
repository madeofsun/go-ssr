<script setup lang="ts">
import { useErrorBoundary } from '@go-ssr/runtime/setup'

defineOptions({ inheritAttrs: false })
const { error, retry } = useErrorBoundary()
</script>

<template>
  <Suspense suspensible :key="error ? 'fallback' : 'default'">
    <slot v-if="error" name="fallback" :error="error" :retry="retry" />
    <slot v-else />
  </Suspense>
</template>
