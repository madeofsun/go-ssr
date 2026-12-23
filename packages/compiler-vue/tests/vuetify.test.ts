import assert from 'node:assert/strict'
import test from 'node:test'
import { compile } from '@go-ssr/compiler-vue'

const component = (name, markup, extra = '') => {
  const source = `<script setup lang="ts">
    import { ${name} } from 'vuetify/components'
    const emit = defineEmits<{ open: [] }>()
  </script><template><section>${markup}</section></template>${extra}`
  return compile({ packageName: 'main', components: { Demo: { filename: 'Demo.go.vue', source } } })
}

test('a named Vuetify component uses the paired Go renderer and drops client listeners', () => {
  const go = component('VBtn', `<VBtn variant="text" @click="emit('open')">Open</VBtn>`)
  assert.match(go, /"github\.com\/madeofsun\/go-ssr\/go-forks\/vuetify"/)
  assert.match(go, /vuetify.VBtn\(out, "text"/)
  assert.doesNotMatch(go, /onClick|emit|\$emit/)
})

for (const [name, markup, failure] of [
  ['VDialog', '<VDialog>Content</VDialog>', /Unsupported native Vuetify component/],
  ['VCard', '<VCard variant="flat" loading>Card</VCard>', /Unsupported native VCard prop/],
  ['VBtn', '<VBtn variant="elevated">Button</VBtn>', /native VBtn variant/],
  ['VTable', '<VTable><template #top>Title</template>Content</VTable>', /default slot only/],
  ['VChip', '<VChip variant="flat" @click="toggle">Chip</VChip>', /Unsupported native VChip prop/],
]) {
  test('reject unsupported Vuetify usage ' + markup, () => {
    assert.throws(() => component(name, markup), failure)
  })
}

test('a root VCard requires opting out of implicit attribute inheritance', () => {
  const card = options =>
    compile({
      packageName: 'main',
      components: {
        Demo: {
          filename: 'Demo.go.vue',
          source: `<script setup lang="ts">
      import { VCard } from 'vuetify/components'
      ${options}
    </script><template><VCard variant="flat" class="ledger">Card</VCard></template>`,
        },
      },
    })

  assert.throws(() => card(''), /explicit props/)
  assert.match(card('defineOptions({ inheritAttrs: false })'), /vuetify.VCard\(out, "flat"/)
})
