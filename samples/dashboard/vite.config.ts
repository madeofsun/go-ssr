import { mergeConfig } from 'vite'
import { generate } from '@go-ssr/platform-vue/generate'
import { projectVite } from '@go-ssr/platform-vue/vite'
import { project } from './platform/project.ts'

export default mergeConfig(projectVite(await generate(project, { typesOnly: true })), {
  preview: { proxy: { '/api/portfolio': 'http://127.0.0.1:4181', '/api/navigation': 'http://127.0.0.1:4181' } },
})
