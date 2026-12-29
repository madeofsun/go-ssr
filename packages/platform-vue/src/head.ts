import { getCurrentInstance } from 'vue'
import type { VueHeadClient } from '@unhead/vue'

// Async components register entries in completion order. Unhead uses the entry
// index to break ties, so resolve a sorted view without changing disposal IDs.
export const orderHead = <T extends VueHeadClient>(head: T): T => {
  const order = new Map<number, number[]>()
  const push = head.push.bind(head)
  head.push = (input, options) => {
    const entry = push(input, options)
    const path: number[] = []
    for (let node = getCurrentInstance(); node; node = node.parent) path.unshift(node.uid)
    order.set(entry._i, path)
    const dispose = entry.dispose
    entry.dispose = () => {
      order.delete(entry._i)
      dispose()
    }
    return entry
  }
  head.hooks?.hook('entries:resolve', ({ entries }) => {
    entries.sort((a, b) => {
      const left = order.get(a._i) ?? []
      const right = order.get(b._i) ?? []
      for (let i = 0; i < Math.min(left.length, right.length); i++) {
        if (left[i] !== right[i]) return left[i] - right[i]
      }
      return left.length - right.length
    })
    entries.forEach((entry, index) => {
      entries[index] = { ...entry, _i: index + 1, _tags: undefined }
    })
  })
  return head
}
