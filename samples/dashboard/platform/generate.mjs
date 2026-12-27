import { generate } from '@go-ssr/platform-vue/generate'
import { project } from './project.ts'

// The development binary also embeds the sample portfolio API.
if (process.argv[2] === '--dev') await import('../../portfolio-service/platform/generate.mjs')

await generate(project)
