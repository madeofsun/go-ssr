# @go-ssr/platform

Shared application setup, Vite integration, Go generation and reference Vue SSR.
Use the [dashboard](https://github.com/madeofsun/go-ssr/tree/main/apps/dashboard)
as a reference for the Vue and Go entry points.

```ts
import { vueGo } from '@go-ssr/platform/vite'

export default vueGo({ root: new URL('./', import.meta.url) })
```

Install the matching [Go module and npm packages](https://github.com/madeofsun/go-ssr#using-the-packages-in-another-project).
The generator uses the application's Go module to resolve imports within `dist-go`.

Production builds emit `assets/NOTICES.txt` from Vite's bundled package licenses.
Add notices for fonts, icons, linked packages and separately licensed code using
`notices: { 'My font': new URL('./licenses/font.txt', import.meta.url) }`.
If a bundled package lacks a license file, use its exact package name as the key
and supply its verified license text. Keep the notices with the build.
