// Independent examples for Vue's server-renderer and compiler-ssr test families.
// See ROADMAP.md for upstream links and the boundaries of this comparison.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { before, test } from 'node:test'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { compile } from './index.mjs'
import { checkMatrix } from './upstream.mjs'

const examples = {
  // Text
  TextScalars: '<p>{{ count }} / {{ enabled }} / {{ text }}</p>',
  TextEncoded: '<span>&lt;note&gt; &amp; `code` ${literal}</span>',
  TextComments: '<div>before<!-- editorial note -->after</div>',
  TextMultiline: '<div>\n   <b>{{ text }}</b>\n   <i>tail</i>\n</div>',
  TextRoots: '<header>{{ text }}</header><footer>{{ count }}</footer>',
  TextLiteral: 'Reading list',
  TextSlash: 'Price \\$value',
  TextEntities: '&lt;title&gt;',
  TextNested: '<div><span>First</span><span>Second</span></div>',
  TextInline: 'Value {{ text }} end',
  TextBindings: '<div><span>{{ text }} items</span><span>Total {{ count }}</span></div>',

  // Element
  ElementVoidTags: '<main><hr><input type="text"><br><img alt="cover"></main>',
  ElementTextarea: '<div><textarea :value="text"></textarea></div>',
  ElementOmitted: '<section ref="panel" ref_key="panel" ref_for :key="text" @click="enabled = false" title="panel" />',
  ElementStaticFlags: '<input disabled checked="checked" readonly>',
  ElementSimple: '<div><p></p><p/></div>',
  ElementNested: '<section><div><i/><b/></div></section>',
  ElementStaticTextarea: '<div><textarea value="a&gt;b"/></div>',
  ElementStaticAttrs: '<div><i id="first" class="inner"/></div>',
  ElementStaticReserved: '<div><i key="k" ref="el"/></div>',
  ElementDynamicReserved: '<div><i :key="text" :ref="text"/></div>',
  ElementDynamicClass: '<div><i id="child" :class="text"/></div>',
  ElementStaticFirst: '<div><i class="base" :class="text"/></div>',
  ElementDynamicFirst: '<div><i :class="text" class="base"/></div>',
  ElementDynamicStyle: '<div><i id="child" :style="text"/></div>',
  ElementBoundStyle: '<div><i style="color:green" :style="{fontSize: count}"/></div>',
  ElementBoundId: '<div><i :id="text" class="base"/></div>',

  // RenderAttrs
  RenderAttrsEscaped: '<div :title="text"><p :data-text="text">{{ text }}</p></div>',
  RenderAttrsBoolean: '<input :checked="enabled" :disabled="!enabled" :aria-checked="enabled">',
  RenderAttrsNestedFlags: '<form><button :disabled="enabled" :aria-disabled="enabled">Run</button></form>',
  RenderAttrsEmpty: '<p :title="empty"><i :title="empty"/></p>',
  RenderAttrsNullable: '<div :title="note"><span :title="note">{{ note }}</span></div>',
  RenderAttrsNames: '<label :htmlFor="text" :readOnly="enabled" :data-count="count">Field</label>',
  RenderAttrsClassString: '<div :class="text"><span :class="text"/></div>',
  RenderAttrsNormal: '<i id="local" :title="text"/>',
  RenderAttrsFalsy: '<i :data-active="enabled" :title="note"/>',
  RenderAttrsDirect: '<div><i :title="text"/></div>',
  RenderAttrsDirectEscape: '<div><i :data-title="text"/></div>',
  RenderAttrsClassArray: `<i :class="['local', 'secondary']"/>`,
  RenderAttrsClassValues: `<div><i :class="text"/><i :class="{active:enabled}"/><i :class="[{active:enabled}, 'last']"/></div>`,
  RenderAttrsStyleObject: `<i :style="{color:'red', '--myVar':count, '-webkit-line-clamp':1}"/>`,
  RenderAttrsStyleValues: `<div><i :style="[{color:'red'}, {fontSize:'12px'}]"/><i :style="{color:'blue'}"/><i :style="text"/></div>`,
  RenderAttrsStyleNumbers: '<div><i :style="{fontSize:null, opacity:count}"/></div>',
  RenderAttrsStyleEscape: '<div><i :style="text"/><i :style="{color:text}"/></div>',

  // VIf
  VIfPlaceholder: '<p v-if="enabled">{{ text }}</p>',
  VIfBranches: '<i v-if="enabled">yes</i><b v-else-if="count > 0">some</b><em v-else>none</em>',
  VIfMulti: '<template v-if="enabled"><b>one</b><b>two</b></template><i v-else>empty</i>',
  VIfList: '<template v-if="enabled"><p v-for="row in rows">{{ row.title }}</p></template>',
  VIfNested: '<p v-if="enabled">Value <span>{{ text }}</span></p>',
  VIfAlternate: '<b v-if="enabled"/><i v-else/>',
  VIfPartial: '<b v-if="enabled"/><i v-else-if="count > 0"/>',
  VIfText: '<template v-if="enabled">Ready</template>',
  VIfSingle: '<template v-if="enabled"><p>Ready</p></template>',
  VIfPair: '<template v-if="enabled"><b>Ready</b><i>Now</i></template>',

  // VFor
  VForText: '<template v-for="row in rows">{{ row.title }}</template>',
  VForMulti: '<template v-for="row in rows"><b>{{ row.title }}</b><i>{{ row.active }}</i></template>',
  VForNested: '<div v-for="row in rows"><span v-for="item in row.items">{{ row.title }} {{ item.name }}</span></div>',
  VForConditional: '<ul><li v-for="row in rows"><b v-if="row.active">{{ row.title }}</b></li></ul>',
  VForBasic: '<p v-for="row in rows"/>',
  VForContent: '<div v-for="row in rows">Item <b>{{ row.title }}</b></div>',
  VForSingle: '<template v-for="row in rows"><i>{{ row.title }}</i></template>',

  // Slots
  SlotsMissing: '<PanelBox/>',
  SlotsExplicit: '<PanelBox><template #default><i>{{ text }}</i><br></template></PanelBox>',
  SlotsNamed: '<PanelBox><template #heading>{{ count }}</template><template #default><strong>{{ text }}</strong></template></PanelBox>',
  SlotsEmpty: '<PanelBox><template #heading></template><i v-if="enabled">visible</i></PanelBox>',
  SlotsEmptyText: '<PanelBox>{{ empty }}</PanelBox>',
  SlotsChild: '<PanelBox><MaybeBox :enabled="enabled"/></PanelBox>',
  SlotsConditional: '<PanelBox><template #heading v-if="enabled">Ready</template></PanelBox>',
  SlotsAlternatives: '<PanelBox><template #heading v-if="enabled">Ready</template><template #heading v-else>Idle</template></PanelBox>',
  SlotsForwarding: '<ForwardBox><template #heading>Title</template>{{ count }}</ForwardBox>',
  SlotsAbsentForward: '<ForwardBox/>',
  SlotsLoop: '<div><PanelBox v-for="row in rows" :key="row.title"><i>{{ row.title }}</i></PanelBox></div>',
  SlotsFragments: '<PanelBox><template v-for="row in rows">{{ empty }}</template></PanelBox>',
  SlotsDelayed: '<PanelBox><i v-if="enabled"/>After</PanelBox>',
  SlotsAvailability: '<SlotCheck><template #extra v-if="enabled">{{ count }}</template></SlotCheck>',
  SlotsImplicit: '<PlainBox>Title <b>Details</b></PlainBox>',
  SlotsText: '<PlainBox>Reading list</PlainBox>',
  SlotsElement: '<PlainBox><i>{{ text }}</i></PlainBox>',
  SlotsPlaceholder: '<PlainBox><template v-if="false"/></PlainBox>',
  SlotsComment: '<PlainBox><!-- ignored --></PlainBox>',
  SlotsMultiline: '<PlainBox><!-- first\nsecond --></PlainBox>',
  SlotsSiblings: '<PlainBox><b>First</b><i>Second</i></PlainBox>',
  SlotsFragmentText: '<PlainBox><template v-if="enabled">Ready</template></PlainBox>',
  SlotsFragmentPair: '<PlainBox><template v-if="enabled"><i>First</i><i>Second</i></template></PlainBox>',
  SlotsOutlet: '<PlainBox>{{ text }}</PlainBox>',
  SlotsNamedOutlet: '<NamedBox><template #title>{{ text }}</template></NamedBox>',
  SlotsFallback: '<FallbackBox :label="text"/>',
  SlotsForwardEmpty: '<PlainForward/>',

  // Inheritance
  InheritanceBasic: '<PanelBox id="parent" class="incoming" :data-count="count" :title="note"/>',
  InheritanceForwarding: '<ForwardBox class="outer" style="color: green" id="override"/>',
  InheritanceManual: '<ManualBox id="manual" class="outer" :title="text"/>',
  InheritanceDisabled: '<NoAttrs class="ignored" :title="text"/>',
  InheritanceProps: '<LabelBox :label="text" :hidden="enabled" :aria-hidden="enabled" @click="enabled = false"/>',
  InheritanceBranch: '<BranchBox :enabled="enabled" data-test="branch"/>',
  InheritanceMultiple: '<SplitBox id="outer" class="incoming"/>',
  InheritanceOrder: '<OrderBox title="parent" class="incoming" style="color:green"/>',
  InheritanceSingle: '<PlainBox title="incoming"/>',
  InheritanceFragment: '<BranchPair :enabled="enabled" id="ignored"/>',
  InheritanceComponent: '<LabelBox id="child" :label="text"/>',
  InheritanceNested: '<section>Parent<LabelBox label="inner"/></section>',
  InheritanceCompiled: '<p>{{ text }}</p>',

  // Merge
  MergeClasses: `<PanelBox :class="['pane', { selected: enabled, idle: !enabled }, [text]]"/>`,
  MergeStyles: `<PanelBox :style="[{ color: text }, { fontSize: '12px', '--accent': count }]"/>`,
  MergeNested: `<div><span class="inner" :class="{active: enabled}" style="color: red" :style="{fontSize: text}"/></div>`,
  MergeStylesFromString: `<PanelBox :style="['background: url(data:image/png;base64,abc); color: blue', { opacity: count }]"/>`,
  MergeFlags: `<PanelBox :class="[enabled && 'yes', { 'is-empty': !enabled }]" :style="{color: null, '--userColor': text}"/>`,
  MergeStrings: `<div :style="text"><span :style="text"/></div>`,
  MergeAfter: `<section><p class="base" :class="'dynamic'"/></section>`,
  MergeBefore: `<section><p :class="'dynamic'" class="base"/></section>`,
}

// Each pair shares a template. Vue receives runtime props, Go receives typed SFCs.
const children = {
  PlainBox: { template: '<div><slot/></div>' },
  NamedBox: { template: '<div><slot name="title"/></div>' },
  FallbackBox: { props: ['label'], script: 'defineProps<{label:string}>()', template: '<slot>Missing {{ label }}</slot>' },
  PlainForward: { template: '<PlainBox><slot/></PlainBox>', script: "import PlainBox from './PlainBox.vue'" },
  BranchPair: { props: ['enabled'], script: 'defineProps<{enabled:boolean}>()', template: '<p v-if="enabled"/><i/>' },
  PanelBox: {
    template: '<article id="base" class="card" style="color:red; padding:2px"><slot name="heading">Untitled</slot><slot>Empty</slot></article>',
  },
  ForwardBox: {
    template: '<PanelBox class="inside" style="color:blue"><template #heading><slot name="heading"/></template><slot/></PanelBox>',
    script: "import PanelBox from './PanelBox.vue'",
  },
  SlotCheck: { template: '<div><aside v-if="$slots.extra"><slot name="extra"/></aside></div>' },
  ManualBox: { inheritAttrs: false, template: '<div><span class="inner" v-bind="$attrs"/></div>' },
  SplitBox: { template: '<header>First</header><footer>Last</footer>' },
  OrderBox: { inheritAttrs: false, template: '<p v-bind="$attrs" title="local" class="inner" style="color:blue"/>' },
  NoAttrs: { inheritAttrs: false, template: '<small class="local">No inheritance</small>' },
  LabelBox: { props: ['label'], script: 'defineProps<{label:string}>()', template: '<p>{{ label }}</p>' },
  BranchBox: { props: ['enabled'], script: 'defineProps<{enabled:boolean}>()', template: '<b v-if="enabled">on</b><i v-else>off</i>' },
  MaybeBox: { props: ['enabled'], script: 'defineProps<{enabled:boolean}>()', template: '<b v-if="enabled">on</b>' },
}

const base = { text: '  A < "B" & C  ', empty: '', count: 0, enabled: false, rows: [] }
const states = [
  base,
  { ...base, note: null, count: 2.5 },
  { ...base, note: '', text: '', enabled: true },
  { ...base, note: 'x&y', enabled: true, rows: [
    { title: '<x>', active: false, items: [] },
    { title: 'y', active: true, items: [{ name: 'α' }, { name: 'β' }] },
  ] },
]
const schema = `
  export interface Item { name: string }
  export interface Row { title: string; active: boolean; items: readonly Item[] }
  export interface Data {
    text: string; empty: string; count: number; enabled: boolean
    note?: string | null; rows: readonly Row[]
  }
`
const templates = Object.entries(examples).map(([name, template]) => ({ name, template }))

let results
before(() => {
  const counts = checkMatrix(templates)
  console.log('Vue upstream cases', counts, '·', templates.length * states.length, 'HTML comparisons')
  // Compile once for the whole matrix. Decode the same JSON into generated Go types.
  const components = Object.fromEntries(templates.map(({ name, template }) => [name, {
    filename: name + '.vue',
    source: `<script setup lang="ts">
      ${Object.keys(children).filter(key => template.includes('<' + key)).map(key => `import ${key} from './${key}.vue'`).join('\n')}
      import type { Data } from './data'
      defineProps<Data>()</script><template>${template}</template>`,
  }]))
  for (const [name, { template, script = '', inheritAttrs }] of Object.entries(children)) {
    const setup = inheritAttrs === false ? 'defineOptions({inheritAttrs: false})' : script
    components[name] = {
      filename: name + '.vue',
      source: `<script setup lang="ts">${setup}</script><template>${template}</template>`,
    }
  }
  const generated = compile({ packageName: 'main', modules: { 'data.ts': schema }, components })
  const dir = mkdtempSync(join(tmpdir(), 'vue-parity-'))
  try {
    const file = join(dir, 'main.go')
    const views = join(dir, 'views.go')
    writeFileSync(views, generated)
    writeFileSync(file, `package main
      import ("encoding/json"; "os"; "vue-go-ssr/go/ssr")
      func main() {
        var states []Data
        if err := json.NewDecoder(os.Stdin).Decode(&states); err != nil { panic(err) }
        views := []func(*ssr.Buffer, *Data){${templates.map(t => 'render' + t.name).join(',')}}
        var output []string
        for _, view := range views {
          for i := range states {
            var out ssr.Buffer
            view(&out, &states[i])
            output = append(output, out.String())
          }
        }
        if err := json.NewEncoder(os.Stdout).Encode(output); err != nil { panic(err) }
      }`)
    results = JSON.parse(execFileSync('sh', ['scripts/go.sh', 'run', file, views], {
      input: JSON.stringify(states), encoding: 'utf8',
    }))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

for (const [index, { name, template }] of templates.entries()) {
  test(`Vue SSR parity: ${name}`, async () => {
    for (const [i, state] of states.entries()) {
      const component = { props: [...Object.keys(base), 'note'], template, compilerOptions: { comments: false } }
      const app = createSSRApp(component, state)
      for (const [key, { template, props, inheritAttrs }] of Object.entries(children)) {
        app.component(key, { template, props, inheritAttrs })
      }
      const expected = await renderToString(app)
      assert.equal(results[index * states.length + i], expected, `${template} with input ${i}`)
    }
  })
}
