<script setup lang="ts">
import { useHead as setHead, useSeoMeta } from '@unhead/vue'
import { useQuery } from '@pinia/colada'
import { greeting } from '../core/greeting.go'
import QueryDetails from '../components/QueryDetails.go.vue'
import Wrap from '../components/Wrap.go.vue'

definePage({ name: 'greeting', props: true })

const props = defineProps<{ target: string }>()
const { data: label, status } = useQuery(() => greeting(props.target))
const initial = status.value

setHead({
  title: label.value ?? 'Greeting unavailable',
  meta: [{ name: 'description', content: 'Greeting ' + props.target }],
  link: [{ rel: 'canonical', href: '/' + props.target }],
})

useSeoMeta({
  ogSiteName: () => props.target,
  ogTitle: () => label.value ?? 'Greeting unavailable',
})
</script>

<template>
  <output>{{ initial }} / {{ status }}</output>
  <Wrap v-if="label !== undefined" :label="label" />
  <p v-else-if="status === 'error'">Greeting unavailable</p>
  <Suspense>
    <QueryDetails :target="props.target" />
  </Suspense>
</template>
