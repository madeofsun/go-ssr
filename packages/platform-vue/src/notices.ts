import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'

type License = {
  name: string
  version: string
  text?: string
}

const report = '.vite/licenses.json'
const fileName = '__static/NOTICES.txt'

export const licenseNotices = (extra: Record<string, URL>): Plugin => {
  let base = '/'

  return {
    name: 'go-ssr-notices',
    apply: 'build',
    config: () => ({ build: { license: { fileName: report } } }),
    configResolved(config) {
      base = config.base
    },
    transformIndexHtml() {
      return [{ tag: 'link', attrs: { rel: 'license', href: base + fileName }, injectTo: 'head' }]
    },
    generateBundle: {
      // Read Vite's inventory after tree shaking and its own license plugin.
      order: 'post',
      handler(_, bundle) {
        const asset = bundle[report]
        if (asset?.type !== 'asset') this.error('Missing Vite license report')
        const licenses: License[] = JSON.parse(Buffer.from(asset.source).toString())
        const groups = new Map<string, string[]>()

        const add = (name: string, text?: string) => {
          const notice = text?.trim()
          if (!notice) this.error(`Missing license text for ${name}. Provide it in vueGo({ notices }).`)
          const names = groups.get(notice) ?? []
          names.push(name)
          groups.set(notice, names)
        }

        // Linked workspace packages and CSS assets can be absent from Vite's inventory.
        add('go-ssr', readFileSync(new URL('../LICENSE', import.meta.url), 'utf8'))
        for (const { name, version, text } of licenses) {
          if (!text && Object.hasOwn(extra, name)) continue
          add(`${name}@${version}`, text)
        }

        for (const [name, url] of Object.entries(extra)) add(name, readFileSync(url, 'utf8'))

        const source = [...groups].map(([text, names]) => names.join('\n') + '\n\n' + text + '\n').join('\n\n')
        this.emitFile({ type: 'asset', fileName, source })
        delete bundle[report]
      },
    },
  }
}
