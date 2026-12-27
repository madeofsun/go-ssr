<script setup lang="ts">
import { onErrorCaptured, onMounted, onUnmounted, ref, useTemplateRef } from 'vue'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ when?: 'visible' }>()
const placeholder = useTemplateRef<HTMLElement>('placeholder')
const state = ref<'waiting' | 'loading' | 'ready' | 'failed'>('waiting')
let observer: IntersectionObserver | undefined

onMounted(() => {
  const load = () => {
    observer?.disconnect()
    state.value = 'loading'
  }

  onErrorCaptured(() => {
    if (state.value !== 'loading') return
    state.value = 'failed'
    return false
  })

  if (props.when !== 'visible' || !placeholder.value || typeof IntersectionObserver === 'undefined') {
    load()
    return
  }

  observer = new IntersectionObserver(entries => {
    if (state.value === 'waiting' && entries.some(entry => entry.isIntersecting)) load()
  })
  observer.observe(placeholder.value)
})
onUnmounted(() => observer?.disconnect())
</script>

<template>
  <div v-if="when === 'visible'" ref="placeholder">
    <Suspense v-if="state === 'loading' || state === 'ready'" @resolve="state === 'loading' && (state = 'ready')">
      <slot />
      <template #fallback><slot name="fallback" /></template>
    </Suspense>
    <slot v-else-if="state === 'failed' && $slots.error" name="error" />
    <slot v-else name="fallback" />
  </div>
  <Suspense v-else-if="state === 'loading' || state === 'ready'" @resolve="state === 'loading' && (state = 'ready')">
    <slot />
    <template #fallback><slot name="fallback" /></template>
  </Suspense>
  <slot v-else-if="state === 'failed' && $slots.error" name="error" />
  <slot v-else name="fallback" />
</template>
