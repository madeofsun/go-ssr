import { failure } from '@go-ssr/compiler/core'
import { posix } from 'node:path'
import { hash } from 'node:crypto'
import { SourceMapConsumer } from 'source-map-js'
import { babelParse, compileTemplate, parse } from 'vue/compiler-sfc'
import { ElementTypes, NodeTypes } from '@vue/compiler-dom'
import type { ComponentSource } from './router.js'

const supportedDirectives = new Set([
  'if',
  'else-if',
  'else',
  'for',
  'bind',
  'on',
  'slot',
  'model',
  'show',
  'text',
  'html',
  'once',
  'memo',
])

// Check directives before Vue drops browser-only operations such as :key.
const checkTemplate = node => {
  for (const prop of node.props ?? []) {
    if (prop.type !== NodeTypes.DIRECTIVE) continue
    const fail = message => {
      throw failure(prop, message)
    }

    if (!supportedDirectives.has(prop.name)) {
      fail(`Unsupported directive v-${prop.name}`)
    }

    if (prop.name === 'text' && (node.tagType !== ElementTypes.ELEMENT || prop.arg || prop.modifiers.length)) {
      fail('Use plain v-text on a native element')
    }

    if (prop.name === 'html') {
      if (node.tagType !== ElementTypes.ELEMENT || prop.arg || prop.modifiers.length || !prop.exp?.content) {
        fail('Use plain v-html with a trusted HTML string on a native element')
      }
      if (
        node.children.length ||
        node.props.some(p => p.type === NodeTypes.DIRECTIVE && ['text', 'model'].includes(p.name))
      ) {
        fail('v-html must be the only source of element content')
      }
    }

    // Vue strips these cache hints from SSR. Keep the browser dependency list
    // side-effect free even though the generated server code never reads it.
    if (prop.name === 'once' && (prop.exp || prop.arg || prop.modifiers.length)) fail('Expected plain v-once')
    if (prop.name === 'memo') {
      const deps = prop.exp?.ast
      if (
        prop.arg ||
        prop.modifiers.length ||
        deps?.type !== 'ArrayExpression' ||
        !deps.elements.every(item => item?.type === 'Identifier')
      ) {
        fail('Expected v-memo with an array of binding names')
      }
    }

    if (prop.name === 'model') {
      if (!['input', 'textarea', 'select'].includes(node.tag) || prop.arg) {
        fail('v-model requires a native input, textarea or select')
      }
      if (prop.modifiers.some(m => !['trim', 'lazy', 'number'].includes(m.content))) {
        fail('Unsupported v-model modifier')
      }
      if (!/^[\w$]+(\.[\w$]+)*$/.test(prop.exp?.content ?? '')) fail('Expected a simple v-model field path')
    }

    if (prop.name === 'show' && (prop.arg || prop.modifiers.length)) fail('Expected plain v-show')

    if (prop.name === 'bind') {
      if (['TransitionGroup', 'transition-group'].includes(node.tag) && prop.arg?.content === 'tag') {
        fail('Use a static TransitionGroup tag')
      }
      if (!prop.arg && prop.exp && !prop.modifiers.length) continue
      if (!prop.arg?.isStatic || prop.modifiers.length) fail('Expected a static attribute name')
      if (prop.arg.content === 'key' && !/^[a-zA-Z]\w*(\.\w+)*$/.test(prop.exp?.content ?? '')) {
        fail('Expected a simple :key field path')
      }
    }
  }

  for (const child of node.children ?? []) checkTemplate(child)
}

type TemplateSource = ComponentSource & { original?: string }

type Position = {
  line: number
  column: number
}

type RenderBody = {
  assets: Map<string, { type: string; code: string }>
  body: ReturnType<typeof babelParse>['program']['body']
  scopeID: string
  location: (position?: Position) => { start: Position }
}

export const assetImport = (source: string) =>
  /^\.{1,2}\/.*\.(?:avif|bmp|gif|ico|jpe?g|png|svg|webp|woff2?|ttf|otf|eot|mp[34]|ogg|wav|webm|pdf|wasm|flac|aac|mov|webmanifest)(?:\?(?:preload|url))?$/i.test(
    source,
  )

export const assetBinding = (filename: string, source: string) => {
  const [file, query] = source.split('?')
  const path = posix.resolve('/', posix.dirname(filename), file)
  return { type: 'string', code: `out.AssetURL(${JSON.stringify(path)}, ${query === 'preload'})` }
}

// Use Vue's own SSR transforms for whitespace, static escaping, comments and
// fragment placement. Parse the compiler output as data. Never execute it.
export const ssrBody = ({ source, filename, original = source }: TemplateSource, development: boolean): RenderBody => {
  const { descriptor, errors } = parse(source, { filename })
  if (errors.length) throw errors[0]
  const { template, styles } = descriptor
  if (!template || template.src || template.lang) throw new Error('Expected an inline HTML template')

  // Vite keeps IDs stable through HMR and adds the source hash in production.
  const scoped = styles.some(style => style.scoped)
  const id = hash('sha256', filename.replaceAll('\\', '/') + (development ? '' : original), 'hex').slice(0, 8)

  checkTemplate(template.ast)
  const result = compileTemplate({
    filename,
    source: template.content,
    id,
    scoped,
    slotted: descriptor.slotted,
    ssr: true,
    isProd: true,
    ssrCssVars: [],
    compilerOptions: { comments: false },
  })
  if (result.errors.length) throw result.errors[0]

  // Preserve assertions as AST nodes so the native expression checker can
  // reject them at the template source location.
  const { program } = babelParse(result.code, { sourceType: 'module', plugins: ['typescript'] })
  const assets = new Map()
  for (const node of program.body) {
    if (node.type !== 'ImportDeclaration') continue
    const path = node.source.value
    if (path === 'vue' || path === 'vue/server-renderer') continue

    if (!assetImport(path)) throw failure(template, 'Unsupported template asset ' + path)
    assets.set(node.specifiers[0].local.name, assetBinding(filename, path))
  }
  const body = program.body.filter(node => node.type !== 'ImportDeclaration')
  if (
    body.length !== 1 ||
    body[0].type !== 'ExportNamedDeclaration' ||
    body[0].declaration?.type !== 'FunctionDeclaration' ||
    body[0].declaration.id?.type !== 'Identifier' ||
    body[0].declaration.id.name !== 'ssrRender'
  ) {
    throw new Error('Unsupported Vue SSR module shape')
  }

  // Vue's generated SSR code can map a call to just the first token of
  // the original expression. Recover its full span from the SFC on error.
  const expressionAt = (node, offset) => {
    if (node.type !== NodeTypes.ROOT && (offset < node.loc.start.offset || offset >= node.loc.end.offset)) return
    if (node.type === NodeTypes.INTERPOLATION) return node.content.loc
    for (const prop of node.props ?? []) {
      if (prop.exp && offset >= prop.exp.loc.start.offset && offset < prop.exp.loc.end.offset) return prop.exp.loc
    }
    for (const child of node.children ?? []) {
      const loc = expressionAt(child, offset)
      if (loc) return loc
    }
  }

  const location = pos => {
    const start = template.loc.start
    if (!pos || !result.map) return { start }
    const map = new SourceMapConsumer(result.map)
    const next = map.originalPositionFor({ ...pos, bias: SourceMapConsumer.LEAST_UPPER_BOUND })
    const source = next.line ? next : map.originalPositionFor(pos)
    if (!source.line) return { start }
    const offset = template.content
      .split('\n', source.line - 1)
      .reduce((offset, line) => offset + line.length + 1, start.offset + source.column)
    return (
      expressionAt(template.ast, offset) ?? {
        start: {
          line: start.line + source.line - 1,
          column: source.column + (source.line === 1 ? start.column - 1 : 0),
        },
      }
    )
  }

  return { assets, body: body[0].declaration.body.body, scopeID: scoped ? 'data-v-' + id : '', location }
}
