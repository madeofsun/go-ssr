// Independent examples for Vue's server-renderer and compiler-ssr test families.
// See ROADMAP.md for upstream links and the boundaries of this comparison.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { hash } from 'node:crypto'
import { before, test } from 'node:test'
import { createSSRApp, inject, onErrorCaptured, ref } from 'vue'
import { compileTemplate } from 'vue/compiler-sfc'
import { renderToString } from 'vue/server-renderer'
import { compile } from '@go-ssr/compiler-vue'
import { checkMatrix } from '../dist/upstream.js'
import * as formats from '@go-ssr/runtime/format'

// Exercise each of Vue's checkbox compilation paths against the same
// models. Array membership takes precedence over a scalar true-value.
const checkboxes = {}
for (const [mode, input] of Object.entries({
  Root: 'type="checkbox"',
  Nested: 'type="checkbox"',
  Dynamic: `:type="'checkbox'"`,
  Spread: `v-bind="{ type: 'checkbox' }"`,
})) {
  for (const [name, model, truth] of [
    ['Mismatch', 'choice', "'yes'"],
    ['False', 'enabled', 'false'],
    ['Zero', 'count', '0'],
    ['Empty', 'choice', 'empty'],
    ['Undefined', 'enabled', 'undefined'],
    ['Loose', 'count', "'0'"],
    ['Array', 'numbers', "'yes'"],
  ]) {
    const field = `<input ${input} value="1" v-model="${model}" :true-value="${truth}">`
    checkboxes[`Checkbox${mode}${name}`] = mode === 'Root' ? field : `<div>${field}</div>`
  }
}

const examples = {
  ...checkboxes,
  SlotKeyedRepeated:
    '<TwinBox><template v-for="name in labels" #[name]><LabelBox :key="name" :label="name"/></template></TwinBox>',
  StyleVendorPrefixes: `<section :style="{WebkitLineClamp: 3, MozAppearance: 'none', msOverflowStyle: 'auto'}"/>`,
  CheckboxOverride: '<TruthBox :label="choice" true-value="no" :checked="true"/>',
  CheckboxRootScalar: '<input type="checkbox" v-model="choice" true-value="yes" false-value="no">',
  CheckboxMergedTruth: `<div><input v-model="choice" type="checkbox" true-value="no" v-bind="{ 'true-value': 'yes' }"></div>`,
  CheckboxPresence:
    '<div><input type="checkbox" v-model="enabled"><input type="checkbox" v-model="enabled" :true-value="undefined"></div>',
  CheckboxLiteralTruth: '<div><input :type="kind" v-model="choice" true-value="yes"></div>',
  CheckboxBoundTruth: '<div><input :type="kind" v-model="choice" :true-value="text"></div>',
  CheckboxAbsentTruth: '<div><input :type="kind" v-model="enabled" :true-value="undefined"></div>',
  CheckboxInherited: '<CheckBox :checked="enabled" type="checkbox" true-value="false"/>',
  SvgMerged: '<div><svg :viewBox="text" v-bind="{preserveAspectRatio: choice}"/></div>',
  SvgTitle: '<svg><title v-bind="{customName: choice}">{{ text }}</title></svg>',
  SvgInherited: '<IconBox :viewBox="text" :preserveAspectRatio="choice" aria-hidden="true"/>',
  SvgPathChild: '<svg><PathBox stroke-width="1"/></svg>',
  TitleBoolean: '<title v-bind="{itemScope: enabled}">{{ text }}</title>',
  HiddenDirect: `<div><b :hidden="enabled"/><i :hidden="count"/><p :hidden="'until-found'"/></div>`,
  HiddenMerged: `<div :hidden="enabled"><p :hidden="flag"/><b :hidden="amount"/><i :hidden="empty"/><span :hidden="'until-found'"/></div>`,
  MediaBoolean: '<video :disablepictureinpicture="enabled" :disableremoteplayback="enabled"/>',
  VideoInline: '<video :playsinline="enabled"/>',
  FileDirectory: '<input type="file" :webkitdirectory="enabled">',
  StaticChildStyle: '<LabelBox :label="text" style="padding: 0; color: navy"/>',
  StaticElementStyle: '<div><span style="display: flex; padding: 2px">{{ text }}</span></div>',
  StaticStyleEscape: '<div><p style="font-family: &quot;A &amp; B&quot;"/></div>',
  StaticAfterBound: `<div><b :style="{color: choice}" style="color: navy; padding: 0"/></div>`,
  StaticRootStyle: '<section style="color: navy; margin: 0"/>',
  StaticSharedStyle: '<StyleBox :enabled="enabled" style="padding: 4px"/>',
  StaticStyleBranches: '<StyleBox :enabled="enabled" class="theme"/>',
  StaticLabelFor: '<div><label htmlFor="book">Title</label></div>',
  StaticOutputFor: '<div><output htmlFor="book">{{ text }}</output></div>',
  StaticFormCharset: '<div><form acceptCharset="utf-8"/></div>',
  StaticMetaEquiv: '<div><meta httpEquiv="refresh"/></div>',
  StaticDivFor: '<div><div htmlFor="book"/></div>',
  StaticBareFor: '<div><label for htmlFor="book"/></div>',
  EmptyRange: '<ol><li v-for="i in 0">{{ i }}</li></ol>',
  AsyncSetup: '<div><AsyncBox :label="text"/></div>',
  AsyncPortal: '<AsyncPortalBox :label="text"/>',
  AsyncSuspense: '<Suspense><AsyncBox :label="text"/><template #fallback>loading</template></Suspense>',
  AsyncPair:
    '<Suspense><div><AsyncBox :label="text"/><AsyncBox :label="choice"/></div><template #fallback>loading</template></Suspense>',
  AsyncHeader: '<Suspense><AsyncLayout><template v-if="enabled" #header>{{ text }}</template></AsyncLayout></Suspense>',
  SuspenseReject: '<Suspense><BoundaryBox/><template #fallback>pending</template></Suspense>',
  SuspensePartial: '<Suspense><div><AsyncBox :label="text"/><BoundaryBox/></div></Suspense>',
  SuspenseRejectInside:
    '<Suspense><div><AsyncBox :label="text"/><Suspense><div><BoundaryBox/></div></Suspense></div></Suspense>',
  SuspenseRejectOutside:
    '<Suspense><div><BoundaryBox/><Suspense><div><AsyncBox :label="text"/></div></Suspense></div></Suspense>',
  DynamicChoice: '<component :is="enabled ? LabelBox : OptionalBox" :label="text" class="selected"/>',
  DynamicImported: '<component :is="PlainBox"><span>slot</span></component>',
  DynamicDirectShow: '<component is="button" v-show="enabled">hi</component>',
  DynamicShow: '<DynamicDiv><DynamicDiv v-show="enabled">hi</DynamicDiv></DynamicDiv>',
  DynamicTag: `<component :is="'p'"><span>{{ text }}</span></component>`,
  DynamicTags: `<component :is="enabled ? 'section' : 'article'" :title="text"><b>{{ count }}</b></component>`,
  DynamicEmptySlot: '<FallbackBox label="here"><component :is="enabled ? PlainBox : null"/></FallbackBox>',
  DynamicEmpty: '<component :is="enabled ? PlainBox : null"/>',
  DynamicSlot: '<DynamicButton><PlainBox><div v-if="enabled">hi</div></PlainBox></DynamicButton>',
  SlotNamedStatic:
    '<TwinBox><template v-for="name in labels" #[name]="{ msg }">{{ msg }} {{ name }}</template></TwinBox>',
  SlotRepeat:
    '<NamedList :names="labels"><template v-for="(key,index) in labels" #[key]="{ msg }">{{ msg }}{{ key }}{{ index }}{{ text }}</template></NamedList>',
  SlotComputed:
    '<NamedList :names="labels"><template #[choice]="{msg}">{{ msg }}</template><template #red="p">{{ p.msg }}</template></NamedList>',
  SlotRuntime: '<ChoiceBox :choice="other"><template #[other.title]>{{ text }}</template></ChoiceBox>',
  SlotConditionalName:
    '<ChoiceBox :choice="other"><template v-if="enabled" #[other.title]>found</template></ChoiceBox>',
  SlotBound: '<PropsBox :options="options" v-slot="{ title, label }">{{ title }} {{ label }}</PropsBox>',
  SlotTransition:
    '<MotionBox/><AppearBox/><MotionBox><slot/></MotionBox><AppearBox><slot/></AppearBox><MotionBox><div v-if="enabled">visible</div></MotionBox>',
  SlotTransitionFallback: '<MotionFallback/><MotionFallback><i v-if="enabled">body</i></MotionFallback>',
  SlotTransitionList: '<GroupBox><b v-for="name in labels">{{ name }}</b></GroupBox>',
  SlotTransitionGroup: '<GroupBox><p v-for="n in 2">{{ n }}</p></GroupBox>',
  SlotInsideTransition: '<MotionBox><i>{{ text }}</i></MotionBox>',
  SlotInsideGroup: '<GroupBox><i>first</i><b>second</b></GroupBox>',
  SlotIfTransition: '<MotionIf :enabled="enabled"><p>{{ text }}</p></MotionIf>',
  TeleportTarget: '<Teleport :to="enabled ? choice : kind"><b>{{ text }}</b></Teleport>',
  TeleportDisabled:
    '<Teleport to="#side" disabled>fixed</Teleport><Teleport to="#side" :disabled="enabled">toggle</Teleport>',
  TeleportContent: '<div><Teleport to="#side"><LabelBox :label="text"/></Teleport></div>',
  TeleportInline: '<section><Teleport to="#side" disabled><i>{{ text }}</i></Teleport></section>',
  TeleportMultiple:
    '<Teleport to="#a">one</Teleport><Teleport to="#b">two</Teleport><Teleport to="#a">{{ text }}</Teleport>',
  TeleportNested: '<Teleport to="#a">one<Teleport to="#a">two</Teleport>three</Teleport>',
  TeleportSlotFallback:
    '<FallbackBox label="here"><Teleport to="#side" :disabled="enabled">{{ text }}</Teleport></FallbackBox>',
  TeleportRepeated: '<div><Teleport v-for="name in labels" :key="name" to="#side"><b>{{ name }}</b></Teleport></div>',
  TeleportSlotSiblings:
    '<FallbackBox label="here"><Teleport to="#side">{{ text }}</Teleport><b v-if="enabled">{{ text }}</b></FallbackBox>',
  TeleportSlot: '<PortalBox>{{ formatFixed(count, 2) }} {{ text }}</PortalBox>',
  SuspenseImplicit: '<Suspense><PlainBox>{{ text }}</PlainBox></Suspense>',
  SuspenseExplicit:
    '<Suspense><template #default><b>{{ text }}</b></template><template #fallback>wait</template></Suspense>',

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

  // Pointer-backed fields, deterministic formatting, and prop forwarding
  ValueEquality:
    '<p>{{ note === undefined }} {{ undefined === note }} {{ note !== undefined }} {{ undefined !== note }} {{ note === empty }}</p>',
  ValueObjects:
    '<p>{{ category === undefined }} {{ selected === null }} {{ category?.name ?? "missing" }} {{ selected?.name ?? "none" }}</p>',
  ValueArrays:
    '<p>{{ books === undefined }} {{ books?.length ?? -1 }} {{ (books ?? []).length }}</p><i v-for="book in books">{{ book.name }}</i>',
  ValueCoalesce:
    '<p>{{ (category ?? selected)?.name ?? "none" }}</p><b v-for="entry in books ?? []">{{ entry.name }}</b>',
  ValueFallback: '<p>{{ note ?? alias ?? "absent" }} {{ amount ?? 7 }} {{ flag ?? true }}</p>',
  ValueText: '<p>{{ note }}|{{ amount }}|{{ flag }}|{{ maybe }}|{{ alias }}</p>',
  ValueTemplateString: '<p>{{ `note=${note} flag=${flag} n=${amount}` }}</p>',
  ValueAttrs:
    '<div :title="note" :data-count="amount" :aria-hidden="flag"><i :title="alias" :data-x="amount" :aria-checked="flag"/></div>',
  ValueFlags: '<input :checked="flag" :disabled="flag"><input :readonly="flag"/>',
  ForwardedProps: '<ForwardLabel label="Read more" title="ok"/><ForwardLabel :label="note"/><ForwardLabel/>',
  ForwardedExplicit: '<ManualForward label="Read more"/><ManualForward/>',
  ForwardedOverride: '<OverrideForward label="parent"/><OverrideForward/>',
  ForwardedMixed: '<MixedForward flag/><MixedForward flag="flag"/><MixedForward :flag="false"/>',
  ForwardedHiddenBoolean: '<FlagForward :hidden="enabled"/><FlagForward hidden/><FlagForward hidden="hidden"/>',
  ForwardedHiddenNumber: '<CountForward :hidden="count"/><CountForward :hidden="amount"/>',
  ForwardedHiddenString: '<TextForward hidden="until-found"/><TextForward hidden="false"/><TextForward hidden=""/>',
  ForwardedNames: '<NameForward line-label="first" lineLabel="last" title="extra"/>',
  ForwardedBoolean:
    '<BooleanBox flag/><ForwardBoolean flag/><ForwardBoolean :flag="false"/><ForwardBoolean :flag="flag"/>',
  ValueBooleanProps:
    '<BooleanBox/><BooleanBox :flag="undefined"/><BooleanBox :flag="false"/><BooleanBox :flag="flag"/>',
  ValueLiteral:
    '<p :title="undefined">{{ null }}{{ undefined }}{{ null === undefined }}{{ undefined === undefined }}</p>',
  ValueProp: '<OptionalBox :label="note"/><OptionalBox/><OptionalBox :label="undefined"/><OptionalBox label=""/>',
  ValueBranch:
    '<p>{{ (enabled ? amount : undefined) ?? 0 }} / {{ maybe === undefined ? "unknown" : (maybe ?? "") }}</p>',
  ValueCompare: '<p>{{ note === alias }} {{ flag === false }} {{ amount === 0 }} {{ amount !== undefined }}</p>',
  ValueNumber:
    '<p>{{ formatNumber(decimal) }} {{ formatNumber(-0) }} {{ formatNumber(1 / 0) }} {{ 0 / 0 }} {{ 5 / 2 }} {{ 0.1 + 0.2 }} {{ 1 / -0 }}</p>',
  ValueMultiply: '<p>{{ factorA * factorB - 1 }} {{ -1 + factorA * factorB }} {{ (factorA * factorB - 1) === 0 }}</p>',
  ValueFixed: '<p :title="formatFixed(decimal, 2)">{{ formatFixed(decimal, 1) }} {{ formatFixed(-1.25, 1) }}</p>',
  ValueUTC: '<time :datetime="formatUTC(epoch)">{{ formatUTC(epoch) }}</time>',
  GuardObject: '<p v-if="category">{{ category.name }}</p><i v-else>none</i>',
  GuardNullable:
    '<p v-if="null === selected">none</p><p v-else-if="selected.name.length > 0">{{ selected.name }}</p><p v-else>{{ selected.name.length }}</p>',
  GuardArrays:
    '<section v-if="books">{{ books.length }}<i v-for="book in books">{{ book.name }}</i></section><b v-else>missing</b>',
  GuardScalar:
    '<p v-if="amount !== undefined">{{ formatFixed(amount, 1) }}</p><i v-if="undefined !== note">{{ note.length }}</i>',
  GuardNested:
    '<p v-if="category"><b v-if="selected && selected.name !== category.name">{{ category.name }} / {{ selected.name }}</b></p>',
  GuardAnd: '<p v-if="books && books.length > 0 && category">{{ category.name }} {{ books.length }}</p>',
  GuardOr:
    '<p v-if="!books || books.length === 0 || !category">none</p><i v-else>{{ category.name }} {{ books.length }}</i>',
  GuardBoolean: '<p>{{ note !== undefined && note.length > 0 }} / {{ amount === undefined || amount > 0 }}</p>',
  GuardTernary:
    '<p>{{ category ? category.name : "none" }} {{ !selected ? 0 : selected.name.length }} {{ amount === undefined ? 0 : amount + 1 }}</p>',
  GuardSlot:
    '<PanelBox><template #heading v-if="category">{{ category.name }}</template><template #heading v-else>unknown</template></PanelBox>',
  GuardStyle: '<p v-show="category" :class="[category && category.name]">{{ category?.name }}</p>',
  GuardRepeat: '<p v-if="note !== undefined">{{ note ?? "none" }} {{ note?.length }} {{ note !== undefined }}</p>',
  SpreadList: '<i v-for="n in [0, ...numbers, count, ...numbers]">{{ n }}</i>',
  SpreadItems: '<i v-for="item in [...(books ?? []), ...extra]">{{ item.name }}</i>',
  SpreadCopy: '<p>{{ ({ ...options, label: text }).label }} / {{ options.label }}</p>',
  SpreadMerge: '<p>{{ ({ ...options, ...other }).title }} / {{ ({ ...options, ...other }).label }}</p>',
  SpreadChild: '<OptionalBox v-bind="options"/>',
  SpreadOverride: '<OptionalBox label="old" v-bind="options" :title="text"/>',
  SpreadAfter: '<OptionalBox v-bind="options" :label="text"/>',
  SpreadLiteral: '<OptionalBox v-bind="{ ...options, label: text }"/>',
  SpreadAttrs: '<div><i title="previous" v-bind="other"/></div>',
  SpreadBoolean: '<BooleanBox v-bind="switches"/>',
  SpreadLoop: '<div><span v-for="item in books" v-bind="item"/></div>',
  SpreadClass: '<PanelBox class="base" v-bind="decoration" style="color:green"/>',
  SpreadFallthrough: `<BoundBox :obj="{ class: 'foo' }" class="bar"/>`,
  SpreadShow: '<div><div v-bind="decoration" style="color:red" :style="{fontSize:14}" v-show="enabled"/></div>',
  SpreadInput:
    '<div><input v-bind="radio" v-model="choice"><input id="x" v-bind="radio" v-model="choice" class="y"></div>',
  SpreadRadio: '<input v-bind="radio" v-model="choice">',
  SpreadClassList: `<div><i :class="['base', ...labels, 'last']"/></div>`,
  SpreadMaps: '<div><i :class="{ ...switches, active: enabled }" :style="{ ...css, marginTop: count }"/></div>',

  // Element
  ElementVoidTags: '<main><hr><input type="text"><br><img alt="cover"></main>',
  ElementText: '<div v-text="text"/>',
  TextareaText: '<textarea v-text="text"/>',
  ElementTextarea: '<div><textarea :value="text"></textarea></div>',
  TextareaDynamic: '<textarea v-bind="field">fallback &amp; text</textarea>',
  TextareaRoot: '<textarea :value="text">fallback</textarea>',
  TextareaLiteral: '<textarea value="a&gt;b"/>',
  TextareaForward: '<AreaBox :value="text" title="incoming"/>',
  TextareaList: '<section><textarea v-for="row in rows" v-bind="{value: row.title}"/></section>',
  HtmlElement: '<section v-html="markup"/>',
  HtmlAndText: '<main><span v-html="markup"/><b>{{ markup }}</b><i v-text="markup"/></main>',
  HtmlTextarea: '<textarea v-html="markup"/>',
  HtmlOptional: '<div><span v-html="note"/><p v-html="enabled ? markup : empty"/></div>',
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
  SvgAttributeNames:
    '<div><svg :viewBox="text" :preserveAspectRatio="choice"><linearGradient :gradientUnits="kind"/><use :xlink:href="note"/></svg></div>',
  SvgRootMerge: '<svg :viewBox="text" :preserveAspectRatio="choice"/>',
  SvgSpread: '<div><svg v-bind="{viewBox: text}"/></div>',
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
  VForIndex: '<p v-for="(label, i) of labels">{{ i }}. {{ label }}</p>',
  VForIndices:
    '<div v-for="(row,i) in rows"><i v-for="(item,j) in row.items">{{ i }}.{{ j }} {{ item.name }}</i></div>',
  VForFields: '<p v-for="({ title, active: on }, i) in rows">{{ title + text }} {{ i }} {{ on }}</p>',
  VForObject: '<span v-for="(value,key,i) in {last:text, first:empty}">{{ i }} {{ key }} {{ value }}</span>',
  VForSlotIndex: '<PlainBox v-for="(row,i) in rows" :key="i">{{ i + 1 }} {{ row.title }}</PlainBox>',
  VForIndexOnly: '<p v-for="(row,i) in rows">{{ i }}</p>',
  VForRange: '<b v-for="(value,i) in 3">{{ i }}: {{ value }}</b><i v-for="n in 0">{{ n }}</i>',
  VForOptional: '<ul><li v-for="book in books">{{ book.name }}</li></ul>',

  // Vue lowers these built-ins to ordinary SSR pushes. Verify the markers,
  // scope IDs and fallthrough attributes as well as the child content.
  TransitionRoot: '<Transition><div/></Transition>',
  KeepAliveRoot: '<KeepAlive><PlainBox/></KeepAlive>',
  TransitionMarker: '<PanelBox><Transition><div v-if="enabled"/></Transition></PanelBox>',
  TransitionNested: '<div/><Transition><div/></Transition>',
  TransitionBasic: '<Transition><div>{{ text }}</div></Transition>',
  TransitionAppear: '<Transition appear><div>{{ text }}</div></Transition>',
  GroupFragment: '<TransitionGroup><div v-for="row in rows" :key="row.title">{{ row.title }}</div></TransitionGroup>',
  GroupTag: '<TransitionGroup tag="ul"><li v-for="label in labels" :key="label">{{ label }}</li></TransitionGroup>',
  GroupIf: '<TransitionGroup tag="ul"><li v-for="n in 2">{{ n }}</li><li v-if="enabled">more</li></TransitionGroup>',
  GroupComment: '<TransitionGroup tag="ul"><li v-for="n in 2">{{ n }}</li><!-- ignored --></TransitionGroup>',
  GroupMulti:
    '<TransitionGroup><b v-for="n in 10"/><i v-for="n in 10"/><template v-if="enabled"><p>ok</p></template></TransitionGroup>',
  GroupAttrs: '<TransitionGroup tag="ul" class="red" id="ok"/>',
  ScopeGroupTag: '<TransitionGroup tag="div" class="red"><span>{{ text }}</span></TransitionGroup>',
  GroupInherited: '<ListGroup class="parent" title="incoming"/>',

  // Slots
  SlotsMissing: '<PanelBox/>',
  SlotsExplicit: '<PanelBox><template #default><i>{{ text }}</i><br></template></PanelBox>',
  SlotsEmptyAttribute: '<PlainBox v-slot="">ok</PlainBox>',
  SlotsOnce: '<PlainBox><LabelBox v-once :label="text"/></PlainBox>',
  SlotsMemo: '<PlainBox><LabelBox v-memo="[]" :label="text"/></PlainBox>',
  SlotsMemoDeps: '<PlainBox><LabelBox v-memo="[text]" :label="text"/></PlainBox>',
  SlotsNamed:
    '<PanelBox><template #heading>{{ count }}</template><template #default><strong>{{ text }}</strong></template></PanelBox>',
  SlotsEmpty: '<PanelBox><template #heading></template><i v-if="enabled">visible</i></PanelBox>',
  SlotsEmptyText: '<PanelBox>{{ empty }}</PanelBox>',
  SlotsChild: '<PanelBox><MaybeBox :enabled="enabled"/></PanelBox>',
  SlotsConditional: '<PanelBox><template #heading v-if="enabled">Ready</template></PanelBox>',
  SlotsAlternatives:
    '<PanelBox><template #heading v-if="enabled">Ready</template><template #heading v-else>Idle</template></PanelBox>',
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
  SlotsProps: '<MessageBox v-slot="{ msg }">{{ msg + text }}</MessageBox>',
  SlotsNestedProps: '<div>parent<MessageBox v-slot="{ msg }"><span>{{ msg }}</span></MessageBox></div>',
  SlotsNamedProps: '<NumberBox><template #foo="{ p, bar }">{{ p }} / {{ bar }}</template></NumberBox>',
  SlotsDynamicOutlet: '<ChoiceBox :choice="other"><template #Updated>selected</template></ChoiceBox>',
  SlotsRecord: '<RowBox :rows="rows" v-slot="{ row: entry, index }">{{ index }}: {{ entry.title }} {{ text }}</RowBox>',
  SlotsSelection:
    '<RowBox :rows="rows" v-slot="{ row }"><i :aria-pressed="labels.includes(row.title)">{{ row.title }}</i></RowBox>',
  ArrayContains: '<p>{{ labels.includes("red") }} {{ labels.includes("") }} {{ ["β"].includes("β") }}</p>',
  SlotsObject:
    '<RowBox :rows="rows" v-slot="data"><b v-if="data.row.active">{{ data.row.title }} {{ data.index }}</b></RowBox>',
  SlotsIgnoreProps: '<MessageBox>static</MessageBox>',
  SlotsScopedFallback: '<RowBox :rows="rows"/><MessageBox/>',
  SlotsPropsConditional:
    '<MessageBox><template v-if="enabled" #default="{ msg }">{{ msg }}</template><template #heading>Head</template></MessageBox>',
  SlotsShadow:
    '<RowBox :rows="rows" v-slot="{ row, index }"><RowBox :rows="rows" v-slot="{ row: inner }">{{ index }} {{ row.title }} {{ inner.title }}</RowBox></RowBox>',
  ScopeSlotProps: '<ScopeMessage v-slot="{ msg: text }"><b>{{ text }}</b></ScopeMessage>',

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
  ClassKeyOrder: `<p :class="{ last: enabled, '2': enabled, 1: enabled }"/>`,
  MergeStyles: `<PanelBox :style="[{ color: text }, { fontSize: '12px', '--accent': count }]"/>`,
  MergeNested: `<div><span class="inner" :class="{active: enabled}" style="color: red" :style="{fontSize: text}"/></div>`,
  MergeStylesFromString: `<PanelBox :style="['background: url(data:image/png;base64,abc); color: blue', { opacity: count }]"/>`,
  MergeFlags: `<PanelBox :class="[enabled && 'yes', { 'is-empty': !enabled }]" :style="{color: null, '--userColor': text}"/>`,
  MergeStrings: `<div :style="text"><span :style="text"/></div>`,
  MergeAfter: `<section><p class="base" :class="'dynamic'"/></section>`,
  MergeBefore: `<section><p :class="'dynamic'" class="base"/></section>`,

  // v-show and style precedence
  ShowRoot: '<article v-show="enabled"/>',
  ShowChild: '<section><i v-show="enabled"/></section>',
  ShowStatic: '<div><p style="color:red" v-show="enabled"/></div>',
  ShowDynamic: '<div><p :style="{color:text}" v-show="enabled"/></div>',
  ShowMixed: '<div><p style="color:red" :style="{fontSize:count}" v-show="enabled"/></div>',
  ShowDisplay: '<div><p v-show="enabled" style="display:flex"/></div>',
  ShowToggle: '<p v-show="enabled">Visible</p>',
  ShowStaticRoot: '<p style="color:red" v-show="enabled"/>',
  ShowDynamicRoot: '<p :style="{opacity:count}" v-show="enabled"/>',
  ShowMixedRoot: '<p :style="{color:text}" style="font-size:12px" v-show="enabled"/>',
  ShowInherited: '<VisibleBox :enabled="enabled" style="display:grid;color:red"/>',

  // Form models, including roots where the input type can fall through
  ModelText:
    '<form><input v-model="text"><input type="email" v-model.trim.lazy="text"><input type="number" v-model.number="count"></form>',
  ModelRoot: '<input v-model="text">',
  ModelInherited: '<FieldBox :label="text" class="incoming"/>',
  ModelRadio:
    '<form><input type="radio" value="0" v-model="count"><input type="radio" :value="text" v-model="empty"></form>',
  ModelRadioRoot: '<input type="radio" value="0" v-model="count">',
  ModelCheck:
    '<div><input type="checkbox" v-model="enabled"><input type="checkbox" value="red" v-model="labels"><input type="checkbox" true-value="yes" false-value="no" v-model="choice"><input type="checkbox" :true-value="text" :false-value="empty" v-model="choice"></div>',
  ModelCheckRoot: '<input type="checkbox" v-model="enabled">',
  ModelCheckGroup: '<input type="checkbox" v-model="labels" value="red">',
  ModelChecks:
    '<div><input type="checkbox" v-model="enabled"><input type="checkbox" v-model="labels" value="red"><input type="checkbox" v-model="choice"></div>',
  ModelArea: '<form><textarea v-model="text">Ignored</textarea></form>',
  ModelAreaRoot: '<textarea v-model="text"/>',
  ModelSelect:
    '<div><select v-model="count"><option value="0">Zero</option><option value="2.5">Other</option></select><select multiple v-model="numbers"><option value="0"/><option value="1"/></select></div>',
  ModelOptions:
    '<select multiple v-model="labels"><option value="red"/><option value="blue" selected/><optgroup label="more"><option v-for="(row,i) in rows" :value="row.title">{{ i }}</option><option v-if="enabled" :value="text"/></optgroup><slot/></select>',
  ModelDynamic:
    '<div><input :type="kind" v-model="choice"><input :type="kind" value="yes" v-model="choice"><input :type="kind" :value="text" v-model="choice"></div>',
  ModelDynamicRoot: '<input :type="kind" v-model="choice" value="yes">',
  ModelTypes: `<form><input :type="'text'" v-model="text"><input :type="'checkbox'" v-model="enabled"><input :type="'checkbox'" value="red" v-model="labels"><input :type="'radio'" value="yes" v-model="choice"></form>`,
  ModelDirect: `<div><input :type="null" v-model="text"><input :type="'email'" v-model="text"><input :type="'checkbox'" v-model="enabled"><input :type="'checkbox'" v-model="numbers" value="1"><input :type="'radio'" v-model="count" value="0"></div>`,
  ModelMerged:
    '<div><FieldBox :label="text" type="email"/><CheckBox :checked="enabled" type="checkbox"/><ChoicesBox :values="numbers" type="checkbox" value="1"/><FieldBox :label="choice" type="radio" value="yes"/></div>',

  // SFC scope IDs, including parent roots and :slotted selectors
  ScopeBasic: '<div><span>{{ text }}</span></div>',
  ScopeText: '<PlainBox>Title</PlainBox>',
  ScopeElements: '<PlainBox><i>{{ text }}</i></PlainBox>',
  ScopeNested: '<PlainBox><i>Outer</i><PlainBox><i>Inner</i></PlainBox></PlainBox>',
  ScopeOutlet: '<SlottedBox><b>{{ text }}</b></SlottedBox>',
  ScopePlain: '<ScopedBox><b>{{ text }}</b></ScopedBox>',
  ScopeOutletChain: '<ScopedForward><i>Content</i></ScopedForward>',
  ScopeDynamic: '<component :is="PlainBox"><span>{{ text }}</span></component>',
  ScopePortal: '<Teleport to="#target"><span>{{ text }}</span></Teleport>',
  ScopeRoot: '<PlainBox/>',
  ScopeChild: '<SlottedBox><ScopedLeaf/></SlottedBox>',
  ScopeForwarded: '<ScopedForward><b><i>Slotted</i></b></ScopedForward>',
  ScopeForwardChild: '<ScopedForward><ScopedLeaf/></ScopedForward>',
  ScopeDisabled: '<NoAttrs class="ignored"/>',
}

// Each pair shares a template. Vue receives runtime props, Go receives typed SFCs.
const asyncSetup = {
  props: ['label'],
  script: `import { message } from './async.go'
    const props = defineProps<{label:string}>()
    const first = await message(props.label)
    const result = await message(first)`,
  setup: async props => ({ result: props.label + '!!' }),
}
const captureCount = Symbol('captureCount')
const forwardToBoth = (child: string) => ({
  script: `import ${child} from './${child}.go.vue'`,
  template: `<${child} v-bind="$attrs"/><span v-bind="$attrs"/>`,
})

const children = {
  BoundaryBox: {
    script: `import { ref, onErrorCaptured } from 'vue'
      import RejectBox from './RejectBox.go.vue'
      const failed = ref(false)
      onErrorCaptured(() => { failed.value = true; return false })`,
    template: '<RejectBox v-if="!failed"/>',
    setup() {
      const failed = ref(false)
      const captured = inject(captureCount)
      onErrorCaptured(error => {
        captured.push(error.message)
        failed.value = true
        return false
      })
      return { failed }
    },
  },
  RejectBox: {
    script: `import { reject } from './async.go'
      const ready = await reject()`,
    template: '<b v-if="ready">loaded</b>',
    async setup() {
      throw new Error('rejected')
    },
  },
  AreaBox: { template: `<textarea :value="'local'"/>` },
  AsyncBox: { ...asyncSetup, template: '<div>{{ result }}</div>' },
  AsyncPortalBox: { ...asyncSetup, template: '<Teleport to="#side"><b>{{ result }}</b></Teleport>' },
  AsyncLayout: {
    script: `import { message } from './async.go'; const title = await message('missing')`,
    setup: async () => ({ title: 'missing!' }),
    template: '<div><slot name="header">{{ title }}</slot></div>',
  },
  DynamicDiv: { template: '<component is="div"><slot/></component>' },
  DynamicButton: { template: '<component is="button"><slot/></component>' },
  TwinBox: { template: '<slot name="red" msg="first">missing</slot><slot name="blue" msg="second">missing</slot>' },
  NamedList: {
    props: ['names'],
    script: 'defineProps<{names: string[]}>()',
    template: '<div v-for="name in names"><slot :name="name" msg="Hi">fallback</slot></div>',
  },
  PropsBox: {
    props: ['options'],
    script: "import type { Options } from './data.go'; defineProps<{options: Options}>()",
    template: '<slot v-bind="options"/>',
  },
  AppearBox: { template: '<Transition appear><slot/></Transition>' },
  MotionFallback: { template: '<Transition><slot>empty</slot></Transition>' },
  MotionBox: { template: '<Transition><slot/></Transition>' },
  MotionIf: {
    props: ['enabled'],
    script: 'defineProps<{enabled:boolean}>()',
    template: '<Transition><slot v-if="enabled"/></Transition>',
  },
  GroupBox: { template: '<TransitionGroup tag="div"><slot/></TransitionGroup>' },
  PortalBox: { template: '<Teleport to="#side"><slot/></Teleport>' },
  MessageBox: {
    template:
      '<div class="child"><slot name="heading"/><slot msg="from slot">missing</slot><b v-if="$slots.default">set</b></div>',
  },
  ScopeMessage: { template: '<div><slot msg="scoped"/></div>' },
  NumberBox: { template: '<slot name="foo" :p="1" bar="2"/>' },
  ChoiceBox: {
    props: ['choice'],
    script: "import type { Other } from './data.go'; defineProps<{choice: Other}>()",
    template: '<slot :name="choice.title">fallback</slot>',
  },
  RowBox: {
    props: ['rows'],
    script: "import type { Row } from './data.go'; defineProps<{rows: Row[]}>()",
    template: '<ul><li v-for="(row,index) in rows"><slot :row="row" :index="index">empty</slot></li></ul>',
  },
  ListGroup: { template: '<TransitionGroup tag="ul" class="list"><li key="row">row</li></TransitionGroup>' },
  BoundBox: {
    props: ['obj'],
    script: 'type Classes = { class: string }; defineProps<{obj: Classes}>()',
    template: '<div v-bind="obj"/>',
  },
  ForwardLabel: {
    script: "import OptionalBox from './OptionalBox.go.vue'",
    template: '<OptionalBox/>',
  },
  ManualForward: {
    inheritAttrs: false,
    script: "import OptionalBox from './OptionalBox.go.vue'",
    template: '<OptionalBox v-bind="$attrs"/><OptionalBox v-bind="$attrs" label="local"/>',
  },
  OverrideForward: {
    script: "import ForwardLabel from './ForwardLabel.go.vue'",
    template: '<ForwardLabel label="local"/>',
  },
  MixedForward: forwardToBoth('BooleanBox'),
  FlagForward: forwardToBoth('HiddenFlagBox'),
  CountForward: forwardToBoth('HiddenCountBox'),
  TextForward: forwardToBoth('HiddenTextBox'),
  HiddenFlagBox: {
    props: { hidden: Boolean },
    script: 'defineProps<{ hidden?: boolean }>()',
    template: '<i>{{ hidden }}</i>',
  },
  HiddenCountBox: {
    props: { hidden: Number },
    script: 'defineProps<{ hidden?: number }>()',
    template: '<i>{{ hidden }}</i>',
  },
  HiddenTextBox: {
    props: { hidden: String },
    script: 'defineProps<{ hidden?: string }>()',
    template: '<i>{{ hidden }}</i>',
  },
  NameForward: {
    script: "import LineBox from './LineBox.go.vue'",
    template: '<LineBox/>',
  },
  LineBox: {
    props: ['lineLabel'],
    script: 'defineProps<{lineLabel?:string}>()',
    template: '<i>{{ lineLabel }}</i>',
  },
  ForwardBoolean: {
    script: "import BooleanBox from './BooleanBox.go.vue'",
    template: '<BooleanBox/>',
  },
  BooleanBox: {
    props: { flag: Boolean },
    script: 'defineProps<{flag?:boolean}>()',
    template: '<input :disabled="flag" :aria-checked="flag" :data-absent="flag === undefined"/>',
  },
  OptionalBox: {
    props: ['label'],
    script: 'defineProps<{label?:string}>()',
    template: '<i>{{ label === undefined }} {{ label === "" }} {{ label ?? "fallback" }}</i>',
  },
  SlottedBox: { template: '<section><slot/></section>' },
  ScopedBox: { template: '<article><slot/></article>' },
  ScopedLeaf: { template: '<div><span>Leaf</span></div>' },
  ScopedForward: {
    template: '<SlottedBox><slot/></SlottedBox>',
    script: "import SlottedBox from './SlottedBox.go.vue'",
  },
  VisibleBox: { props: ['enabled'], script: 'defineProps<{enabled:boolean}>()', template: '<p v-show="enabled"/>' },
  FieldBox: { props: ['label'], script: 'defineProps<{label:string}>()', template: '<input v-model="label">' },
  CheckBox: { props: ['checked'], script: 'defineProps<{checked:boolean}>()', template: '<input v-model="checked">' },
  ChoicesBox: { props: ['values'], script: 'defineProps<{values:number[]}>()', template: '<input v-model="values">' },
  PlainBox: { template: '<div><slot/></div>' },
  NamedBox: { template: '<div><slot name="title"/></div>' },
  FallbackBox: {
    props: ['label'],
    script: 'defineProps<{label:string}>()',
    template: '<slot>Missing {{ label }}</slot>',
  },
  PlainForward: { template: '<PlainBox><slot/></PlainBox>', script: "import PlainBox from './PlainBox.go.vue'" },
  BranchPair: { props: ['enabled'], script: 'defineProps<{enabled:boolean}>()', template: '<p v-if="enabled"/><i/>' },
  PanelBox: {
    template:
      '<article id="base" class="card" style="color:red; padding:2px"><slot name="heading">Untitled</slot><slot>Empty</slot></article>',
  },
  ForwardBox: {
    template:
      '<PanelBox class="inside" style="color:blue"><template #heading><slot name="heading"/></template><slot/></PanelBox>',
    script: "import PanelBox from './PanelBox.go.vue'",
  },
  SlotCheck: { template: '<div><aside v-if="$slots.extra"><slot name="extra"/></aside></div>' },
  TruthBox: {
    props: ['label'],
    script: 'defineProps<{label:string}>()',
    template: '<input type="checkbox" v-model="label" true-value="yes">',
  },
  IconBox: { template: '<svg viewBox="0 0 16 16"><path d="M1 1"/></svg>' },
  PathBox: { template: '<path :pathLength="12"/>' },
  StyleBox: {
    props: ['enabled'],
    script: 'defineProps<{enabled:boolean}>()',
    template: '<p v-if="enabled" style="font-size: 15px; margin: 0"/><span v-else style="font-size: 12px"/>',
  },
  ManualBox: { inheritAttrs: false, template: '<div><span class="inner" v-bind="$attrs"/></div>' },
  SplitBox: { template: '<header>First</header><footer>Last</footer>' },
  OrderBox: { inheritAttrs: false, template: '<p v-bind="$attrs" title="local" class="inner" style="color:blue"/>' },
  NoAttrs: { inheritAttrs: false, template: '<small class="local">No inheritance</small>' },
  LabelBox: { props: ['label'], script: 'defineProps<{label:string}>()', template: '<p>{{ label }}</p>' },
  BranchBox: {
    props: ['enabled'],
    script: 'defineProps<{enabled:boolean}>()',
    template: '<b v-if="enabled">on</b><i v-else>off</i>',
  },
  MaybeBox: { props: ['enabled'], script: 'defineProps<{enabled:boolean}>()', template: '<b v-if="enabled">on</b>' },
}

const base = {
  text: '  A < "B" & C  ',
  empty: '',
  count: 0,
  enabled: false,
  rows: [],
  field: {},
  markup: '<em data-kind="test">A &amp; B</em>',
  options: { label: 'Option <1>', title: 'Help' },
  other: { title: 'Updated' },
  switches: {},
  decoration: { class: 'panel', style: 'font-size:12px' },
  extra: [{ name: 'last' }],
  radio: { type: 'radio', value: 'yes' },
  css: { color: 'blue' },
  selected: null,
  decimal: 1.25,
  epoch: 0,
  factorA: 1 + Number.EPSILON,
  factorB: 1 - Number.EPSILON,
  choice: 'yes',
  kind: 'text',
  numbers: [],
  labels: [],
}
const states = [
  base,
  {
    ...base,
    field: { value: '<a> & "b"' },
    markup: '',
    books: [],
    selected: { name: 'other' },
    alias: 'backup',
    decimal: -2.55,
    epoch: -1,
    count: 2.5,
    kind: 'radio',
    numbers: [0, 1],
    labels: ['red'],
  },
  {
    ...base,
    field: { value: '' },
    note: '',
    amount: 0,
    flag: false,
    alias: '',
    maybe: '',
    decimal: 1e-7,
    epoch: 1709164800001,
    switches: { flag: false },
    other: { title: '', id: '' },
    category: { name: '' },
    books: [{ name: 'one' }],
    text: '',
    enabled: true,
    kind: 'checkbox',
    choice: '',
    numbers: [1],
  },
  {
    ...base,
    note: 'x&y',
    amount: 3.125,
    flag: true,
    alias: 'x&y',
    maybe: 'X',
    decimal: 1e21,
    epoch: 253402300799999,
    switches: { flag: true },
    other: { title: 'New', id: 'a&b' },
    category: { name: '<one>' },
    selected: { name: 'two' },
    books: [{ name: 'x&y' }, { name: 'two' }],
    enabled: true,
    kind: 'radio',
    choice: 'no',
    labels: ['blue', '<x>'],
    rows: [
      { title: '<x>', active: false, items: [] },
      { title: 'y', active: true, items: [{ name: 'α' }, { name: 'β' }] },
    ],
  },
]
const schema = `
  export type Item = { name: string }
  export type Row = { title: string; active: boolean; items: readonly Item[] }
  export type Options = { label: string; title: string }
  export type Other = { title: string; id?: string }
  export type Switches = { flag?: boolean }
  export type Decoration = { class: string; style: string }
  export type Radio = { type: string; value: string }
  export type CSS = { color: string }
  export type Field = { value?: string }
  export type Data = {
    field: Field; markup: string
    css: CSS
    radio: Radio
    options: Options; other: Other; switches: Switches; decoration: Decoration; extra: readonly Item[]
    text: string; empty: string; count: number; enabled: boolean
    note?: string; rows: readonly Row[]
    amount?: number; flag?: boolean; alias?: string; maybe?: string
    category?: Item; selected: Item | null; books?: readonly Item[]
    decimal: number; epoch: number; factorA: number; factorB: number
    choice: string; kind: string; numbers: number[]; labels: readonly string[]
  }
`
const templates = Object.entries(examples).map(([name, template]) => ({ name, template }))

let results
const scopedViews = new Map()
before(async () => {
  const counts = checkMatrix(templates)
  console.log('Vue upstream cases', counts, '·', templates.length * states.length, 'HTML comparisons')
  // Compile once for the whole matrix. Decode the same JSON into generated Go types.
  const components = Object.fromEntries(
    templates.map(({ name, template }) => [
      name,
      {
        filename: name + '.go.vue',
        source: `<script setup lang="ts">
      ${Object.keys(children)
        .filter(key => template.includes(key))
        .map(key => `import ${key} from './${key}.go.vue'`)
        .join('\n')}
      import type { Data } from './data.go'
      import { formatNumber, formatFixed, formatUTC } from '@go-ssr/runtime/format'
      defineProps<Data>()</script><template>${template}</template>`,
      },
    ]),
  )

  for (const [name, { template, script = '', inheritAttrs }] of Object.entries(children)) {
    const setup = inheritAttrs === false ? script + '\ndefineOptions({inheritAttrs: false})' : script
    components[name] = {
      filename: name + '.go.vue',
      source: `<script setup lang="ts">${setup}</script><template>${template}</template>`,
    }
  }

  // Scoped templates need Vue's SFC module compiler. Its in-memory template
  // compiler only supports function mode, which omits scope IDs.
  const modules = mkdtempSync(fileURLToPath(new URL('./.scope-', import.meta.url)))
  try {
    for (const [name, spec] of Object.entries(components)) {
      if (!name.startsWith('Scope') && name !== 'SlottedBox') continue
      const slotted = ['SlottedBox', 'ScopedForward', 'ScopeMessage'].includes(name)
      spec.source += `<style scoped>${slotted ? ':slotted(b)' : 'div'} { color: red }</style>`
      const id = hash('sha256', spec.filename + spec.source).slice(0, 8)
      const template = children[name]?.template ?? examples[name]
      const result = compileTemplate({
        source: template,
        filename: spec.filename,
        id,
        scoped: true,
        slotted,
        ssr: true,
        ssrCssVars: [],
        isProd: true,
        compilerOptions: { comments: false },
      })

      assert.deepEqual(result.errors, [])
      const file = join(modules, name + '.mjs')
      writeFileSync(file, result.code)
      const { ssrRender } = await import(pathToFileURL(file))
      scopedViews.set(name, { ssrRender, __scopeId: 'data-v-' + id })
    }
  } finally {
    rmSync(modules, { recursive: true, force: true })
  }

  const generated = compile({
    packageName: 'main',
    modules: {
      'data.go.ts': schema,
      'async.go.ts': `import { Routine } from '@go-ssr/runtime/async'
      export async function message(value: string) { return value + '!' }
      export async function reject() { return await Routine.withTimeout(0, async () => true) }`,
    },
    components,
  })
  const dir = mkdtempSync(join(tmpdir(), 'vue-parity-'))
  try {
    const file = join(dir, 'main.go')
    const views = join(dir, 'views.go')
    writeFileSync(views, generated)
    writeFileSync(
      file,
      `package main
      import ("context"; "encoding/json"; "os"; "github.com/madeofsun/go-ssr/packages/runtime/go/ssr")
      func main() {
        var states []Data
        if err := json.NewDecoder(os.Stdin).Decode(&states); err != nil { panic(err) }
        views := []func(*ssr.Buffer, *Data){${templates.map(t => 'render' + t.name).join(',')}}
        var output []any
        for _, view := range views {
          for i := range states {
            var out ssr.Buffer
            out.SetRequest(context.Background(), nil)
            view(&out, &states[i])
            if err := out.Err(); err != nil { panic(err) }
            output = append(output, []any{out.String(), out.Teleports()})
          }
        }
        if err := json.NewEncoder(os.Stdout).Encode(output); err != nil { panic(err) }
      }`,
    )
    results = JSON.parse(
      execFileSync('go', ['run', file, views], {
        input: JSON.stringify(states),
        encoding: 'utf8',
      }),
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

for (const [index, { name, template }] of templates.entries()) {
  test(`Vue SSR parity: ${name}`, async () => {
    for (const [i, state] of states.entries()) {
      const props = Object.fromEntries(
        [...Object.keys(base), 'note', 'amount', 'alias', 'maybe', 'books', 'category'].map(key => [key, null]),
      )
      const component = {
        props: { ...props, flag: Boolean },
        template,
        setup: () => ({ ...formats, ...children }),
        compilerOptions: { comments: false },
      }
      const app = createSSRApp({ ...component, ...scopedViews.get(name) }, state)
      const captured = []
      app.provide(captureCount, captured)

      // Vue still visits the child's template after the rejected setup.
      // Its missing flag produces a comment, matching the native fallback.
      if (template.includes('BoundaryBox')) {
        app.config.warnHandler = message => {
          assert.match(message, /Property "ready" was accessed during render but is not defined/)
        }
      }

      for (const [key, { template, props, setup, inheritAttrs }] of Object.entries(children)) {
        app.component(key, { template, props, setup, inheritAttrs, ...scopedViews.get(key) })
      }

      const context = {}
      const expected = await renderToString(app, context)

      assert.deepEqual(captured, template.includes('BoundaryBox') ? ['rejected'] : [])
      assert.deepEqual(
        results[index * states.length + i],
        [expected, context.teleports ?? null],
        `${template} with input ${i}`,
      )
    }
  })
}
