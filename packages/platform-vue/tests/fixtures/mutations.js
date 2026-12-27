import { createSSRApp, h, onMounted } from 'vue'
import { createPinia } from 'pinia'
import { PiniaColada } from '@pinia/colada'
import { defineMutation } from '@go-ssr/runtime/data'

createSSRApp({
  setup() {
    const write = defineMutation('/api/probe').useMutation()
    onMounted(() => {
      window.autosave = new Promise(resolve => setTimeout(resolve, 1)).then(() => write.mutateAsync({ value: 7 }))
    })
    const onSubmit = async event => {
      event.preventDefault()
      await new Promise(resolve => setTimeout(resolve, 1))
      await write.mutateAsync({ value: 11 })
      await write.mutateAsync({ value: 99 })
      window.saved = true
    }
    return () => h('form', { onSubmit }, [h('input'), h('button', 'Save')])
  },
})
  .use(createPinia())
  .use(PiniaColada)
  .mount('#app')
