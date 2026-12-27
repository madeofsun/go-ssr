// The compiler tracks runtime packages separately from standard library imports.
// Resolve only import metadata, never strings in the application's source.
export const goPackages = {
  apperror: 'packages/runtime/go/apperror',
  ssr: 'packages/runtime/go/ssr',
  data: 'packages/runtime/go/data',
  routine: 'packages/runtime/go/routine',
  colada: 'go-forks/colada',
  pinia: 'go-forks/pinia',
  router: 'go-forks/vue-router',
} as const

const paths = new Set<string>(Object.values(goPackages))

export const goImports = (runtimeModule = 'github.com/madeofsun/go-ssr') => {
  if (!/^[\w.~-]+(?:\/[\w.~-]+)*$/.test(runtimeModule) || runtimeModule.split('/').some(s => s === '.' || s === '..')) {
    throw new Error(`Invalid Go runtimeModule: ${runtimeModule}`)
  }
  return (name: string) => (paths.has(name) ? `${runtimeModule}/${name}` : name)
}
