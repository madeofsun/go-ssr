import { readFileSync, readdirSync } from 'node:fs'

const fixtures = new URL('./fixtures/', import.meta.url)
export const cases = readdirSync(fixtures)
  .filter(file => file.endsWith('.json'))
  .map(file => {
    const name = file.slice(0, -5)
    return {
      name,
      state: JSON.parse(readFileSync(new URL(file, fixtures), 'utf8')),
      expected: new URL(`./expected/${name}.html`, import.meta.url),
    }
  })
