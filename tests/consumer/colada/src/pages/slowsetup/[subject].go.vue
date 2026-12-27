<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import { useSuspenseQuery } from '@go-ssr/platform-vue/colada'
import QueryDetails from '../../components/QueryDetails.go.vue'
import { greeting } from '../../core/greeting.go'
import optional from '../../loaders/optional.go'

definePage({ name: 'slowsetup', props: true, meta: { key: 'path', loader: optional, layout: 'delayed' } })

const props = defineProps<{ subject: string }>()
const { status } = await useSuspenseQuery(greeting(props.subject))
const { data } = useQuery(greeting(props.subject))
</script>

<template>
  <p id="accepted">{{ status }} {{ data }}</p>
  <Suspense>
    <QueryDetails :target="props.subject" />
  </Suspense>
</template>
