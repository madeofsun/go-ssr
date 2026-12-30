<script lang="ts">
export { useFirst, useSecond } from '../loaders/pair.go'
</script>
<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { useFirst, useSecond, useBrowser, useDerived } from '../loaders/pair.go'

definePage({ name: 'pair', meta: { loaders: [useFirst, useBrowser, useDerived] } })
useHead({ titleTemplate: title => (title ? title + ' | Shop' : 'Shop') })
const { data: first, isLoading } = useFirst()
const { data: second } = useSecond()
const { data: derived } = useDerived()
const { data: clientValue } = useBrowser()
const initialClientValue = clientValue.value ?? 'empty'
</script>

<template>
  <p>{{ first }} / {{ second }} / {{ isLoading }}</p>
  <p>{{ derived }}</p>
  <output>{{ initialClientValue }} / {{ clientValue }}</output>
</template>
