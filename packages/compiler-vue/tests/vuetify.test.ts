import assert from 'node:assert/strict'
import test from 'node:test'
import { compile } from '@go-ssr/compiler-vue'
import { vuetifyIntegration } from '../../../samples/dashboard/platform/vuetify-integration.ts'

const component = (name, markup, extra = '') => {
  const source = `<script setup lang="ts">
    import { ${name} } from 'vuetify/components'
    const emit = defineEmits<{ open: [] }>()
  </script><template><section>${markup}</section></template>${extra}`
  return compile({
    packageName: 'main',
    integrations: [vuetifyIntegration],
    components: { Demo: { filename: 'Demo.go.vue', source } },
  })
}

test('an aliased Vuetify component uses the paired Go renderer and drops client listeners', () => {
  const go = component('VBtn as Action', `<Action variant="text" @click="emit('open')">Open</Action>`)
  assert.match(go, /"github\.com\/madeofsun\/go-ssr\/go-forks\/vuetify"/)
  assert.match(go, /_integration1\.VBtn\(out, _integration1\.VBtnProps\{Variant: "text"\}/)
  assert.doesNotMatch(go, /onClick|emit|\$emit/)
})

for (const [name, markup, failure] of [
  ['VDialog', '<VDialog>Content</VDialog>', /Export VDialog .* excluded from SSR/],
  ['VCard', '<VCard variant="flat" loading>Card</VCard>', /Unsupported VCard prop or attribute loading/],
  ['VBtn', '<VBtn variant="elevated">Button</VBtn>', /Unsupported VBtn prop variant/],
  ['VTable', '<VTable><template #top>Title</template>Content</VTable>', /Unsupported slot top for VTable/],
  ['VChip', '<VChip variant="flat" @click="toggle">Chip</VChip>', /Unsupported VChip prop or attribute onClick/],
]) {
  test('reject unsupported Vuetify usage ' + markup, () => {
    assert.throws(() => component(name, markup), failure)
  })
}

test('a root VCard requires opting out of implicit attribute inheritance', () => {
  const card = options =>
    compile({
      packageName: 'main',
      integrations: [vuetifyIntegration],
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
  assert.match(
    card('defineOptions({ inheritAttrs: false })'),
    /_integration1\.VCard\(out, _integration1\.VCardProps\{Variant: "flat"\}/,
  )
})
