<script setup lang="ts">
import { onMounted } from 'vue'
import { useErrorBoundary } from '@go-ssr/runtime/setup'

defineOptions({ inheritAttrs: false })
const props = defineProps<{
  retryOnClient?: boolean
  onError?: (error: unknown) => void
}>()
const { error, clearBoundaryError } = useErrorBoundary(error => props.onError?.(error))
const initial = error.value
onMounted(() => {
  if (props.retryOnClient && initial && error.value === initial) clearBoundaryError()
})
</script>

<template>
  <Suspense suspensible :key="error ? 'error' : 'default'">
    <slot v-if="error" name="error" :error="error" :clearBoundaryError="clearBoundaryError" />
    <slot v-else />
  </Suspense>
</template>
