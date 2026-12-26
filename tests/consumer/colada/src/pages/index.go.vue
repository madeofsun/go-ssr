<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import { greeting } from '../core/greeting.go'
import Wrap from '../components/Wrap.go.vue'

const { data: label } = useQuery(greeting())
</script>

<template>
  <Wrap v-if="label === 'from Go'" :label="label" />
</template>
