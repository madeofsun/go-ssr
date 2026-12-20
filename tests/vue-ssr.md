# Vue 3.5.26 SSR compatibility

Each row represents one upstream test in its output mode. The line number links to Vue.
Passing means a unique [local template](../packages/compiler-vue/ssr-parity.test.mjs) exercises
the behavior and must match Vue HTML in all four input states. Compiler rows compare
observable output. Vue itself checks JavaScript snapshots and internal helpers too.

Unsupported means the native subset lacks part of the behavior or an equivalent test.
Excluded means the case targets an API outside the native template compiler.
Run `npm run test:parity` to validate the mapping and execute the comparisons.
See the [roadmap](../ROADMAP.md) for the update procedure.

<!-- inventory 131d20e904834acdd0916d177a76c4a53a9d1d0b502e17931103019784cdc897 -->

## compiler-ssr/ssrComponent.spec.ts

<!-- spec 9fe32f6c5be295ef0a078a923ac62dcf20432ec63c70f01cef5e262598a628ed -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L4](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L4) | `ssr: components › basic` | Passing | `InheritanceComponent` |
| [L21](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L21) | `ssr: components › event listeners` | Unsupported | Passing listeners to server code |
| [L34](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L34) | `ssr: components › dynamic component` | Unsupported | Dynamic components |
| [L57](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L57) | `ssr: components › slots › implicit default slot` | Passing | `SlotsImplicit` |
| [L82](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L82) | `ssr: components › slots › explicit default slot` | Unsupported | Scoped default slot with destructuring |
| [L107](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L107) | `ssr: components › slots › empty attribute should not produce syntax error` | Unsupported | Empty v-slot expression |
| [L112](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L112) | `ssr: components › slots › named slots` | Passing | `SlotsNamed` |
| [L150](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L150) | `ssr: components › slots › v-if slot` | Passing | `SlotsConditional` |
| [L183](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L183) | `ssr: components › slots › v-for slot` | Unsupported | Dynamic scoped slots from a loop |
| [L218](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L218) | `ssr: components › slots › nested transform scoping in vnode branch` | Excluded | VNode branch code generation |
| [L293](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L293) | `ssr: components › slots › slot content with v-once` | Unsupported | v-once directive |
| [L321](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L321) | `ssr: components › slots › slot content with v-memo` | Unsupported | v-memo directive |
| [L350](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L350) | `ssr: components › slots › built-in fallthroughs › transition` | Unsupported | Transition wrapper |
| [L361](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L361) | `ssr: components › slots › built-in fallthroughs › keep-alive` | Unsupported | KeepAlive wrapper |
| [L376](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L376) | `ssr: components › slots › built-in fallthroughs › should push marker string if is slot root` | Unsupported | Built-in wrapper fragment markers |
| [L418](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L418) | `ssr: components › custom directive › basic` | Unsupported | Custom directives |

## compiler-ssr/ssrElement.spec.ts

<!-- spec 83ffefcbc5c58184c3facecf2de97f164dcd28fa29321edad5e4f1f5b9fbdbcf -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L5](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L5) | `ssr: element › basic elements` | Passing | `ElementSimple` |
| [L14](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L14) | `ssr: element › nested elements` | Passing | `ElementNested` |
| [L20](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L20) | `ssr: element › void element` | Passing | `ElementVoidTags` |
| [L25](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L25) | `ssr: element › children override › v-html` | Unsupported | Raw HTML directive |
| [L33](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L33) | `ssr: element › children override › v-text` | Unsupported | v-text directive |
| [L41](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L41) | `ssr: element › children override › <textarea> with dynamic value` | Passing | `ElementTextarea` |
| [L50](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L50) | `ssr: element › children override › <textarea> with static value` | Passing | `ElementStaticTextarea` |
| [L56](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L56) | `ssr: element › children override › <textarea> with dynamic v-bind` | Unsupported | Object binding on textarea |
| [L74](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L74) | `ssr: element › children override › multiple _ssrInterpolate at parent and child import dependency once` | Excluded | JavaScript helper import count |
| [L96](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L96) | `ssr: element › children override › should pass tag to custom elements w/ dynamic v-bind` | Unsupported | Custom elements with object bindings |
| [L113](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L113) | `ssr: element › attrs › static attrs` | Passing | `ElementStaticAttrs` |
| [L119](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L119) | `ssr: element › attrs › ignore static key/ref` | Passing | `ElementStaticReserved` |
| [L125](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L125) | `ssr: element › attrs › ignore v-bind key/ref` | Passing | `ElementDynamicReserved` |
| [L131](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L131) | `ssr: element › attrs › v-bind:class` | Passing | `ElementDynamicClass` |
| [L140](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L140) | `ssr: element › attrs › static class + v-bind:class` | Passing | `ElementStaticFirst` |
| [L149](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L149) | `ssr: element › attrs › v-bind:class + static class` | Passing | `ElementDynamicFirst` |
| [L158](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L158) | `ssr: element › attrs › v-bind:style` | Passing | `ElementDynamicStyle` |
| [L167](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L167) | `ssr: element › attrs › static style + v-bind:style` | Passing | `ElementBoundStyle` |
| [L176](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L176) | `ssr: element › attrs › v-bind:arg (boolean)` | Passing | `RenderAttrsNestedFlags` |
| [L185](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L185) | `ssr: element › attrs › v-bind:arg (non-boolean)` | Passing | `ElementBoundId` |
| [L194](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L194) | `ssr: element › attrs › v-bind:[arg]` | Unsupported | Dynamic attribute keys |
| [L223](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L223) | `ssr: element › attrs › v-bind="obj"` | Unsupported | General object spreads |
| [L277](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L277) | `ssr: element › attrs › should ignore v-on` | Unsupported | Object forms of v-on and v-bind |
| [L296](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L296) | `ssr: element › custom directives › custom dir without children` | Unsupported | Custom directive compilation |
| [L306](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L306) | `ssr: element › custom directives › custom dir with children` | Unsupported | Custom directive compilation |
| [L315](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L315) | `ssr: element › custom directives › custom dir with normal attrs` | Unsupported | Custom directive compilation |
| [L326](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L326) | `ssr: element › custom directives › custom dir with v-bind` | Unsupported | Custom directive compilation |
| [L340](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L340) | `ssr: element › custom directives › custom dir with v-text` | Unsupported | Custom directive compilation |
| [L351](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L351) | `ssr: element › custom directives › custom dir with v-text and normal attrs` | Unsupported | Custom directive compilation |
| [L362](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L362) | `ssr: element › custom directives › mulptiple custom dirs with v-text` | Unsupported | Custom directive compilation |
| [L373](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L373) | `ssr: element › custom directives › custom dir with object v-bind` | Unsupported | Custom directive compilation |
| [L384](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L384) | `ssr: element › custom directives › custom dir with object v-bind + normal bindings` | Unsupported | Custom directive compilation |

## compiler-ssr/ssrFallthroughAttrs.spec.ts

<!-- spec 5e765318aec53f1ccc972b0c55cb585cf65b4fd042889e06d5bb6cbe4518bbe3 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L4](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrFallthroughAttrs.spec.ts#L4) | `ssr: attrs fallthrough › basic` | Passing | `InheritanceSingle` |
| [L14](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrFallthroughAttrs.spec.ts#L14) | `ssr: attrs fallthrough › with comments` | Unsupported | Preserving authored root comments |
| [L25](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrFallthroughAttrs.spec.ts#L25) | `ssr: attrs fallthrough › should not inject to non-single-root if branches` | Passing | `InheritanceFragment` |
| [L40](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrFallthroughAttrs.spec.ts#L40) | `ssr: attrs fallthrough › fallthrough component content (root with comments)` | Unsupported | Transition with root comments |
| [L52](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrFallthroughAttrs.spec.ts#L52) | `ssr: attrs fallthrough › fallthrough component content (with whitespace: 'preserve')` | Unsupported | Preserve whitespace option |
| [L76](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrFallthroughAttrs.spec.ts#L76) | `ssr: attrs fallthrough › should not inject to fallthrough component content if not root` | Unsupported | Nested Transition attributes |

## compiler-ssr/ssrInjectCssVars.spec.ts

<!-- spec 600e5f1cfebf91abc8c2cd6289036ff393bde04c6738310b91c51d01a8fac63f -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L5](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrInjectCssVars.spec.ts#L5) | `ssr: inject <style vars> › basic` | Unsupported | SFC style variable injection |
| [L21](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrInjectCssVars.spec.ts#L21) | `ssr: inject <style vars> › fragment` | Unsupported | SFC style variable injection |
| [L40](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrInjectCssVars.spec.ts#L40) | `ssr: inject <style vars> › passing on to components` | Unsupported | SFC style variable injection |
| [L60](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrInjectCssVars.spec.ts#L60) | `ssr: inject <style vars> › v-if branches` | Unsupported | SFC style variable injection |
| [L84](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrInjectCssVars.spec.ts#L84) | `ssr: inject <style vars> › w/ suspense` | Unsupported | SFC style variable injection |
| [L116](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrInjectCssVars.spec.ts#L116) | `ssr: inject <style vars> › inject helpers` | Unsupported | SFC style variable injection |

## compiler-ssr/ssrPortal.spec.ts

<!-- spec cc4082b12534e3e2fc9f5854ee331860cd5225d54fa57f48b7ec4908dbce3e0e -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L4](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrPortal.spec.ts#L4) | `ssr compile: teleport › should work` | Unsupported | Teleport rendering |
| [L17](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrPortal.spec.ts#L17) | `ssr compile: teleport › disabled prop handling` | Unsupported | Teleport rendering |

## compiler-ssr/ssrScopeId.spec.ts

<!-- spec 540fec1957d0b572685246c49e1b0eec182fe5305d4771a5fa63a9f75fa069f2 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L6](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrScopeId.spec.ts#L6) | `ssr: scopeId › basic` | Unsupported | Scoped CSS identifiers |
| [L21](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrScopeId.spec.ts#L21) | `ssr: scopeId › inside slots (only text)` | Unsupported | Scoped CSS identifiers |
| [L51](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrScopeId.spec.ts#L51) | `ssr: scopeId › inside slots (with elements)` | Unsupported | Scoped CSS identifiers |
| [L80](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrScopeId.spec.ts#L80) | `ssr: scopeId › nested slots` | Unsupported | Scoped CSS identifiers |
| [L129](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrScopeId.spec.ts#L129) | `ssr: scopeId › scopeId is correctly transform to scope attribute of transition-group ` | Unsupported | Scoped CSS identifiers |

## compiler-ssr/ssrSlotOutlet.spec.ts

<!-- spec af975c50e906924f13433fbc6b9852477aebf2dafcbc948b6329148c71f3446e -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L5](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrSlotOutlet.spec.ts#L5) | `ssr: <slot> › basic` | Passing | `SlotsOutlet` |
| [L15](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrSlotOutlet.spec.ts#L15) | `ssr: <slot> › with name` | Passing | `SlotsNamedOutlet` |
| [L25](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrSlotOutlet.spec.ts#L25) | `ssr: <slot> › with dynamic name` | Unsupported | Dynamic slot name |
| [L35](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrSlotOutlet.spec.ts#L35) | `ssr: <slot> › with props` | Unsupported | Scoped slot props |
| [L49](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrSlotOutlet.spec.ts#L49) | `ssr: <slot> › with fallback` | Passing | `SlotsFallback` |
| [L62](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrSlotOutlet.spec.ts#L62) | `ssr: <slot> › with scopeId` | Unsupported | Scoped CSS identifiers |
| [L76](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrSlotOutlet.spec.ts#L76) | `ssr: <slot> › with scopeId + slotted:false` | Unsupported | Scoped CSS identifiers |
| [L91](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrSlotOutlet.spec.ts#L91) | `ssr: <slot> › with forwarded scopeId` | Unsupported | Scoped CSS identifiers |
| [L119](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrSlotOutlet.spec.ts#L119) | `ssr: <slot> › inside transition` | Unsupported | Transitions around slots |
| [L131](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrSlotOutlet.spec.ts#L131) | `ssr: <slot> › inside transition-group` | Unsupported | Transitions around slots |
| [L147](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrSlotOutlet.spec.ts#L147) | `ssr: <slot> › with v-if inside transition` | Unsupported | Transitions around slots |

## compiler-ssr/ssrSuspense.spec.ts

<!-- spec 5af901a19c00e96eb9d9cd50fc43ed73f7024e5561db30bef5186e2e0e86c708 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L4](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrSuspense.spec.ts#L4) | `ssr compile: suspense › implicit default` | Unsupported | Suspense rendering |
| [L22](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrSuspense.spec.ts#L22) | `ssr compile: suspense › explicit slots` | Unsupported | Suspense rendering |

## compiler-ssr/ssrText.spec.ts

<!-- spec b4a57ab219d916b6cc7b5bfbd1c69f6108f99be1f1349b98e3b5235dbf180048 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L5](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrText.spec.ts#L5) | `ssr: text › static text` | Passing | `TextLiteral` |
| [L9](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrText.spec.ts#L9) | `ssr: text › static text with template string special chars` | Passing | `TextEncoded` |
| [L15](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrText.spec.ts#L15) | `ssr: text › static text with char escape` | Passing | `TextSlash` |
| [L24](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrText.spec.ts#L24) | `ssr: text › comments` | Unsupported | Preserving authored comments |
| [L30](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrText.spec.ts#L30) | `ssr: text › static text escape` | Passing | `TextEntities` |
| [L36](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrText.spec.ts#L36) | `ssr: text › nested elements with static text` | Passing | `TextNested` |
| [L44](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrText.spec.ts#L44) | `ssr: text › interpolation` | Passing | `TextInline` |
| [L54](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrText.spec.ts#L54) | `ssr: text › nested elements with interpolation` | Passing | `TextBindings` |

## compiler-ssr/ssrTransition.spec.ts

<!-- spec d8729b5f46f2a4c6c22cb50b07839a19f45733e16d3d0003b4b80bce52607ec6 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L4](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrTransition.spec.ts#L4) | `transition › basic` | Unsupported | Transition rendering |
| [L15](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrTransition.spec.ts#L15) | `transition › with appear` | Unsupported | Transition rendering |

## compiler-ssr/ssrTransitionGroup.spec.ts

<!-- spec 5bc5b4dbe079574334843447552ea815bb5c04e13f5b0e93bac7c56f1e62ff68 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L6](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrTransitionGroup.spec.ts#L6) | `transition-group › basic` | Unsupported | TransitionGroup rendering |
| [L23](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrTransitionGroup.spec.ts#L23) | `transition-group › with static tag` | Unsupported | TransitionGroup rendering |
| [L42](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrTransitionGroup.spec.ts#L42) | `transition-group › with static tag + v-if comment` | Unsupported | TransitionGroup rendering |
| [L64](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrTransitionGroup.spec.ts#L64) | `transition-group › with static tag + comment` | Unsupported | TransitionGroup rendering |
| [L82](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrTransitionGroup.spec.ts#L82) | `transition-group › with dynamic tag` | Unsupported | TransitionGroup rendering |
| [L104](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrTransitionGroup.spec.ts#L104) | `transition-group › with dynamic tag shorthand` | Unsupported | TransitionGroup rendering |
| [L126](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrTransitionGroup.spec.ts#L126) | `transition-group › with multi fragments children` | Unsupported | TransitionGroup rendering |
| [L154](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrTransitionGroup.spec.ts#L154) | `transition-group › attribute fallthrough` | Unsupported | TransitionGroup rendering |

## compiler-ssr/ssrVFor.spec.ts

<!-- spec 93288dc5bd7b31e145ec1c48526789c6082669657cfe83862e55555c9421e2bf -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L4](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVFor.spec.ts#L4) | `ssr: v-for › basic` | Passing | `VForBasic` |
| [L18](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVFor.spec.ts#L18) | `ssr: v-for › nested content` | Passing | `VForContent` |
| [L33](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVFor.spec.ts#L33) | `ssr: v-for › nested v-for` | Unsupported | Index alias in outer loop |
| [L61](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVFor.spec.ts#L61) | `ssr: v-for › template v-for (text)` | Passing | `VForText` |
| [L76](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVFor.spec.ts#L76) | `ssr: v-for › template v-for (single element)` | Passing | `VForSingle` |
| [L93](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVFor.spec.ts#L93) | `ssr: v-for › template v-for (multi element)` | Passing | `VForMulti` |
| [L115](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVFor.spec.ts#L115) | `ssr: v-for › render loop args should not be prefixed` | Unsupported | Destructured loop with index |

## compiler-ssr/ssrVIf.spec.ts

<!-- spec f0808bce366f300229bc4a37b6bd715d7ddcba686c054930fc433256360f566a -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L4](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVIf.spec.ts#L4) | `ssr: v-if › basic` | Passing | `VIfPlaceholder` |
| [L18](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVIf.spec.ts#L18) | `ssr: v-if › with nested content` | Passing | `VIfNested` |
| [L33](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVIf.spec.ts#L33) | `ssr: v-if › v-if + v-else` | Passing | `VIfAlternate` |
| [L48](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVIf.spec.ts#L48) | `ssr: v-if › v-if + v-else-if` | Passing | `VIfPartial` |
| [L65](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVIf.spec.ts#L65) | `ssr: v-if › v-if + v-else-if + v-else` | Passing | `VIfBranches` |
| [L82](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVIf.spec.ts#L82) | `ssr: v-if › <template v-if> (text)` | Passing | `VIfText` |
| [L96](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVIf.spec.ts#L96) | `ssr: v-if › <template v-if> (single element)` | Passing | `VIfSingle` |
| [L112](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVIf.spec.ts#L112) | `ssr: v-if › <template v-if> (multiple element)` | Passing | `VIfPair` |
| [L128](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVIf.spec.ts#L128) | `ssr: v-if › <template v-if> (with v-for inside)` | Passing | `VIfList` |
| [L148](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVIf.spec.ts#L148) | `ssr: v-if › <template v-if> + normal v-else` | Passing | `VIfMulti` |

## compiler-ssr/ssrVModel.spec.ts

<!-- spec 8065179e670f02df7e3cd64da4582f42821352c761a0db3f6c66b409ee6ea6c6 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L8](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L8) | `ssr: v-model › <input> (text types)` | Unsupported | v-model compilation |
| [L36](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L36) | `ssr: v-model › <select v-model>` | Unsupported | v-model compilation |
| [L297](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L297) | `ssr: v-model › <input type="radio">` | Unsupported | v-model compilation |
| [L313](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L313) | `ssr: v-model › <input type="checkbox">` | Unsupported | v-model compilation |
| [L379](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L379) | `ssr: v-model › <textarea>` | Unsupported | v-model compilation |
| [L394](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L394) | `ssr: v-model › <input :type="x">` | Unsupported | v-model compilation |
| [L445](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L445) | `ssr: v-model › <input v-bind="obj">` | Unsupported | v-model compilation |

## compiler-ssr/ssrVShow.spec.ts

<!-- spec f96d8e3c8a33b443a90f4a9557763487eaccdcbef67d68f20031bcb897125ace -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L8](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVShow.spec.ts#L8) | `ssr: v-show › basic as root` | Unsupported | v-show compilation |
| [L21](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVShow.spec.ts#L21) | `ssr: v-show › basic` | Unsupported | v-show compilation |
| [L36](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVShow.spec.ts#L36) | `ssr: v-show › with static style` | Unsupported | v-show compilation |
| [L54](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVShow.spec.ts#L54) | `ssr: v-show › with dynamic style` | Unsupported | v-show compilation |
| [L73](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVShow.spec.ts#L73) | `ssr: v-show › with static + dynamic style` | Unsupported | v-show compilation |
| [L95](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVShow.spec.ts#L95) | `ssr: v-show › with style + display` | Unsupported | v-show compilation |
| [L113](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVShow.spec.ts#L113) | `ssr: v-show › with v-bind` | Unsupported | v-show compilation |

## server-renderer/render.spec.ts

<!-- spec 01874822bd3468fd95e16afb0a4a7a38f3224d1b580cbac984b1cd731ba021c4 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L70](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L70) | `renderToString › should apply app context` | Excluded | Runtime app context and component lookup |
| [L84](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L84) | `renderToString › warnings should be suppressed by app.config.warnHandler` | Excluded | Vue warning handler |
| [L97](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L97) | `renderToString › components › vnode components` | Excluded | JavaScript render functions and VNodes |
| [L112](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L112) | `renderToString › components › option components returning render from setup` | Excluded | JavaScript render functions and VNodes |
| [L125](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L125) | `renderToString › components › setup components returning render from setup` | Excluded | JavaScript render functions and VNodes |
| [L138](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L138) | `renderToString › components › components using defineComponent with extends option` | Excluded | Options API extends |
| [L157](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L157) | `renderToString › components › components using defineComponent with mixins option` | Excluded | Options API mixins |
| [L178](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L178) | `renderToString › components › optimized components` | Excluded | Handwritten JavaScript ssrRender |
| [L193](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L193) | `renderToString › components › nested vnode components` | Excluded | JavaScript render functions and VNodes |
| [L212](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L212) | `renderToString › components › nested optimized components` | Excluded | Handwritten JavaScript ssrRender |
| [L233](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L233) | `renderToString › components › nested template components` | Passing | `InheritanceNested` |
| [L246](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L246) | `renderToString › components › template components with dynamic class attribute after static` | Passing | `MergeAfter` |
| [L255](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L255) | `renderToString › components › template components with dynamic class attribute before static` | Passing | `MergeBefore` |
| [L264](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L264) | `renderToString › components › mixing optimized / vnode / template components` | Excluded | JavaScript render functions and VNodes |
| [L322](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L322) | `renderToString › components › async components` | Unsupported | Async components |
| [L348](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L348) | `renderToString › components › parallel async components` | Unsupported | Parallel asynchronous components |
| [L403](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L403) | `renderToString › slots › nested components with optimized slots` | Excluded | Handwritten JavaScript slot functions |
| [L468](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L468) | `renderToString › slots › nested components with vnode slots` | Excluded | JavaScript render functions and VNodes |
| [L514](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L514) | `renderToString › slots › nested components with template slots` | Unsupported | Scoped template slots |
| [L532](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L532) | `renderToString › slots › nested render fn components with template slots` | Excluded | JavaScript render functions and VNodes |
| [L559](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L559) | `renderToString › slots › template slots forwarding` | Passing | `SlotsForwarding` |
| [L579](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L579) | `renderToString › slots › template slots forwarding, empty slot` | Passing | `SlotsForwardEmpty` |
| [L600](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L600) | `renderToString › slots › template slots forwarding, empty slot w/ fallback` | Passing | `SlotsAbsentForward` |
| [L623](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L623) | `renderToString › vnode element › props` | Excluded | JavaScript render functions and VNodes |
| [L631](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L631) | `renderToString › vnode element › text children` | Excluded | JavaScript render functions and VNodes |
| [L635](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L635) | `renderToString › vnode element › array children` | Excluded | JavaScript render functions and VNodes |
| [L650](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L650) | `renderToString › vnode element › void elements` | Excluded | JavaScript render functions and VNodes |
| [L654](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L654) | `renderToString › vnode element › innerHTML` | Excluded | JavaScript render functions and VNodes |
| [L668](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L668) | `renderToString › vnode element › textContent` | Excluded | JavaScript render functions and VNodes |
| [L682](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L682) | `renderToString › vnode element › textarea value` | Excluded | JavaScript render functions and VNodes |
| [L698](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L698) | `renderToString › vnode component › KeepAlive` | Excluded | JavaScript render functions and VNodes |
| [L705](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L705) | `renderToString › vnode component › Transition` | Excluded | JavaScript render functions and VNodes |
| [L716](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L716) | `renderToString › raw vnode types › Text` | Excluded | JavaScript render functions and VNodes |
| [L722](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L722) | `renderToString › raw vnode types › Comment` | Excluded | JavaScript render functions and VNodes |
| [L736](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L736) | `renderToString › raw vnode types › Static` | Excluded | JavaScript render functions and VNodes |
| [L746](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L746) | `renderToString › scopeId › basic` | Unsupported | Scoped CSS |
| [L756](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L756) | `renderToString › scopeId › with client-compiled vnode slots` | Unsupported | Scoped CSS with client VNodes |
| [L782](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L782) | `renderToString › integration w/ compiled template › render` | Passing | `InheritanceCompiled` |
| [L795](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L795) | `renderToString › integration w/ compiled template › handle compiler errors` | Excluded | Runtime template compilation errors |
| [L808](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L808) | `renderToString › integration w/ compiled template › reset current instance after rendering error` | Excluded | Vue current instance after errors |
| [L825](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L825) | `renderToString › integration w/ compiled template › reset current instance after error in data` | Excluded | Options API error handling |
| [L843](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L843) | `renderToString › reset current instance after error in errorCaptured` | Excluded | Vue errorCaptured hook |
| [L869](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L869) | `renderToString › serverPrefetch` | Unsupported | Server prefetch lifecycle |
| [L888](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L888) | `renderToString › serverPrefetch w/ async setup` | Unsupported | Server prefetch lifecycle |
| [L909](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L909) | `renderToString › error handling w/ async setup` | Unsupported | Async setup error handling |
| [L945](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L945) | `renderToString › effect onInvalidate does not error` | Excluded | Reactive effect invalidation |
| [L957](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L957) | `renderToString › assets should be resolved correctly` | Excluded | Runtime asset resolution |
| [L985](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L985) | `renderToString › onServerPrefetch` | Unsupported | Server prefetch lifecycle |
| [L1005](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L1005) | `renderToString › multiple onServerPrefetch` | Unsupported | Server prefetch lifecycle |
| [L1037](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L1037) | `renderToString › onServerPrefetch are run in parallel` | Unsupported | Server prefetch lifecycle |
| [L1066](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L1066) | `renderToString › onServerPrefetch with serverPrefetch option` | Unsupported | Server prefetch lifecycle |
| [L1097](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L1097) | `renderToString › mixed in serverPrefetch` | Excluded | Options API mixins |
| [L1120](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L1120) | `renderToString › many serverPrefetch` | Unsupported | Server prefetch lifecycle |
| [L1155](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L1155) | `renderToString › onServerPrefetch throwing error` | Unsupported | Server prefetch lifecycle |
| [L1191](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L1191) | `renderToString › computed reactivity during SSR with onServerPrefetch` | Unsupported | Async prefetch with reactive mutation |
| [L70](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L70) | `renderToNodeStream › should apply app context` | Excluded | Node stream API |
| [L84](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L84) | `renderToNodeStream › warnings should be suppressed by app.config.warnHandler` | Excluded | Node stream API |
| [L97](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L97) | `renderToNodeStream › components › vnode components` | Excluded | Node stream API |
| [L112](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L112) | `renderToNodeStream › components › option components returning render from setup` | Excluded | Node stream API |
| [L125](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L125) | `renderToNodeStream › components › setup components returning render from setup` | Excluded | Node stream API |
| [L138](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L138) | `renderToNodeStream › components › components using defineComponent with extends option` | Excluded | Node stream API |
| [L157](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L157) | `renderToNodeStream › components › components using defineComponent with mixins option` | Excluded | Node stream API |
| [L178](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L178) | `renderToNodeStream › components › optimized components` | Excluded | Node stream API |
| [L193](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L193) | `renderToNodeStream › components › nested vnode components` | Excluded | Node stream API |
| [L212](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L212) | `renderToNodeStream › components › nested optimized components` | Excluded | Node stream API |
| [L233](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L233) | `renderToNodeStream › components › nested template components` | Excluded | Node stream API |
| [L246](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L246) | `renderToNodeStream › components › template components with dynamic class attribute after static` | Excluded | Node stream API |
| [L255](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L255) | `renderToNodeStream › components › template components with dynamic class attribute before static` | Excluded | Node stream API |
| [L264](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L264) | `renderToNodeStream › components › mixing optimized / vnode / template components` | Excluded | Node stream API |
| [L322](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L322) | `renderToNodeStream › components › async components` | Excluded | Node stream API |
| [L348](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L348) | `renderToNodeStream › components › parallel async components` | Excluded | Node stream API |
| [L403](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L403) | `renderToNodeStream › slots › nested components with optimized slots` | Excluded | Node stream API |
| [L468](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L468) | `renderToNodeStream › slots › nested components with vnode slots` | Excluded | Node stream API |
| [L514](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L514) | `renderToNodeStream › slots › nested components with template slots` | Excluded | Node stream API |
| [L532](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L532) | `renderToNodeStream › slots › nested render fn components with template slots` | Excluded | Node stream API |
| [L559](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L559) | `renderToNodeStream › slots › template slots forwarding` | Excluded | Node stream API |
| [L579](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L579) | `renderToNodeStream › slots › template slots forwarding, empty slot` | Excluded | Node stream API |
| [L600](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L600) | `renderToNodeStream › slots › template slots forwarding, empty slot w/ fallback` | Excluded | Node stream API |
| [L623](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L623) | `renderToNodeStream › vnode element › props` | Excluded | Node stream API |
| [L631](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L631) | `renderToNodeStream › vnode element › text children` | Excluded | Node stream API |
| [L635](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L635) | `renderToNodeStream › vnode element › array children` | Excluded | Node stream API |
| [L650](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L650) | `renderToNodeStream › vnode element › void elements` | Excluded | Node stream API |
| [L654](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L654) | `renderToNodeStream › vnode element › innerHTML` | Excluded | Node stream API |
| [L668](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L668) | `renderToNodeStream › vnode element › textContent` | Excluded | Node stream API |
| [L682](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L682) | `renderToNodeStream › vnode element › textarea value` | Excluded | Node stream API |
| [L698](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L698) | `renderToNodeStream › vnode component › KeepAlive` | Excluded | Node stream API |
| [L705](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L705) | `renderToNodeStream › vnode component › Transition` | Excluded | Node stream API |
| [L716](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L716) | `renderToNodeStream › raw vnode types › Text` | Excluded | Node stream API |
| [L722](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L722) | `renderToNodeStream › raw vnode types › Comment` | Excluded | Node stream API |
| [L736](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L736) | `renderToNodeStream › raw vnode types › Static` | Excluded | Node stream API |
| [L746](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L746) | `renderToNodeStream › scopeId › basic` | Excluded | Node stream API |
| [L756](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L756) | `renderToNodeStream › scopeId › with client-compiled vnode slots` | Excluded | Node stream API |
| [L782](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L782) | `renderToNodeStream › integration w/ compiled template › render` | Excluded | Node stream API |
| [L795](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L795) | `renderToNodeStream › integration w/ compiled template › handle compiler errors` | Excluded | Node stream API |
| [L808](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L808) | `renderToNodeStream › integration w/ compiled template › reset current instance after rendering error` | Excluded | Node stream API |
| [L825](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L825) | `renderToNodeStream › integration w/ compiled template › reset current instance after error in data` | Excluded | Node stream API |
| [L843](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L843) | `renderToNodeStream › reset current instance after error in errorCaptured` | Excluded | Node stream API |
| [L869](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L869) | `renderToNodeStream › serverPrefetch` | Excluded | Node stream API |
| [L888](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L888) | `renderToNodeStream › serverPrefetch w/ async setup` | Excluded | Node stream API |
| [L909](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L909) | `renderToNodeStream › error handling w/ async setup` | Excluded | Node stream API |
| [L945](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L945) | `renderToNodeStream › effect onInvalidate does not error` | Excluded | Node stream API |
| [L957](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L957) | `renderToNodeStream › assets should be resolved correctly` | Excluded | Node stream API |
| [L985](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L985) | `renderToNodeStream › onServerPrefetch` | Excluded | Node stream API |
| [L1005](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L1005) | `renderToNodeStream › multiple onServerPrefetch` | Excluded | Node stream API |
| [L1037](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L1037) | `renderToNodeStream › onServerPrefetch are run in parallel` | Excluded | Node stream API |
| [L1066](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L1066) | `renderToNodeStream › onServerPrefetch with serverPrefetch option` | Excluded | Node stream API |
| [L1097](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L1097) | `renderToNodeStream › mixed in serverPrefetch` | Excluded | Node stream API |
| [L1120](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L1120) | `renderToNodeStream › many serverPrefetch` | Excluded | Node stream API |
| [L1155](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L1155) | `renderToNodeStream › onServerPrefetch throwing error` | Excluded | Node stream API |
| [L1191](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L1191) | `renderToNodeStream › computed reactivity during SSR with onServerPrefetch` | Excluded | Node stream API |
| [L70](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L70) | `pipeToNodeWritable › should apply app context` | Excluded | Node stream API |
| [L84](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L84) | `pipeToNodeWritable › warnings should be suppressed by app.config.warnHandler` | Excluded | Node stream API |
| [L97](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L97) | `pipeToNodeWritable › components › vnode components` | Excluded | Node stream API |
| [L112](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L112) | `pipeToNodeWritable › components › option components returning render from setup` | Excluded | Node stream API |
| [L125](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L125) | `pipeToNodeWritable › components › setup components returning render from setup` | Excluded | Node stream API |
| [L138](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L138) | `pipeToNodeWritable › components › components using defineComponent with extends option` | Excluded | Node stream API |
| [L157](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L157) | `pipeToNodeWritable › components › components using defineComponent with mixins option` | Excluded | Node stream API |
| [L178](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L178) | `pipeToNodeWritable › components › optimized components` | Excluded | Node stream API |
| [L193](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L193) | `pipeToNodeWritable › components › nested vnode components` | Excluded | Node stream API |
| [L212](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L212) | `pipeToNodeWritable › components › nested optimized components` | Excluded | Node stream API |
| [L233](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L233) | `pipeToNodeWritable › components › nested template components` | Excluded | Node stream API |
| [L246](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L246) | `pipeToNodeWritable › components › template components with dynamic class attribute after static` | Excluded | Node stream API |
| [L255](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L255) | `pipeToNodeWritable › components › template components with dynamic class attribute before static` | Excluded | Node stream API |
| [L264](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L264) | `pipeToNodeWritable › components › mixing optimized / vnode / template components` | Excluded | Node stream API |
| [L322](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L322) | `pipeToNodeWritable › components › async components` | Excluded | Node stream API |
| [L348](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L348) | `pipeToNodeWritable › components › parallel async components` | Excluded | Node stream API |
| [L403](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L403) | `pipeToNodeWritable › slots › nested components with optimized slots` | Excluded | Node stream API |
| [L468](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L468) | `pipeToNodeWritable › slots › nested components with vnode slots` | Excluded | Node stream API |
| [L514](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L514) | `pipeToNodeWritable › slots › nested components with template slots` | Excluded | Node stream API |
| [L532](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L532) | `pipeToNodeWritable › slots › nested render fn components with template slots` | Excluded | Node stream API |
| [L559](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L559) | `pipeToNodeWritable › slots › template slots forwarding` | Excluded | Node stream API |
| [L579](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L579) | `pipeToNodeWritable › slots › template slots forwarding, empty slot` | Excluded | Node stream API |
| [L600](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L600) | `pipeToNodeWritable › slots › template slots forwarding, empty slot w/ fallback` | Excluded | Node stream API |
| [L623](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L623) | `pipeToNodeWritable › vnode element › props` | Excluded | Node stream API |
| [L631](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L631) | `pipeToNodeWritable › vnode element › text children` | Excluded | Node stream API |
| [L635](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L635) | `pipeToNodeWritable › vnode element › array children` | Excluded | Node stream API |
| [L650](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L650) | `pipeToNodeWritable › vnode element › void elements` | Excluded | Node stream API |
| [L654](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L654) | `pipeToNodeWritable › vnode element › innerHTML` | Excluded | Node stream API |
| [L668](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L668) | `pipeToNodeWritable › vnode element › textContent` | Excluded | Node stream API |
| [L682](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L682) | `pipeToNodeWritable › vnode element › textarea value` | Excluded | Node stream API |
| [L698](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L698) | `pipeToNodeWritable › vnode component › KeepAlive` | Excluded | Node stream API |
| [L705](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L705) | `pipeToNodeWritable › vnode component › Transition` | Excluded | Node stream API |
| [L716](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L716) | `pipeToNodeWritable › raw vnode types › Text` | Excluded | Node stream API |
| [L722](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L722) | `pipeToNodeWritable › raw vnode types › Comment` | Excluded | Node stream API |
| [L736](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L736) | `pipeToNodeWritable › raw vnode types › Static` | Excluded | Node stream API |
| [L746](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L746) | `pipeToNodeWritable › scopeId › basic` | Excluded | Node stream API |
| [L756](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L756) | `pipeToNodeWritable › scopeId › with client-compiled vnode slots` | Excluded | Node stream API |
| [L782](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L782) | `pipeToNodeWritable › integration w/ compiled template › render` | Excluded | Node stream API |
| [L795](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L795) | `pipeToNodeWritable › integration w/ compiled template › handle compiler errors` | Excluded | Node stream API |
| [L808](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L808) | `pipeToNodeWritable › integration w/ compiled template › reset current instance after rendering error` | Excluded | Node stream API |
| [L825](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L825) | `pipeToNodeWritable › integration w/ compiled template › reset current instance after error in data` | Excluded | Node stream API |
| [L843](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L843) | `pipeToNodeWritable › reset current instance after error in errorCaptured` | Excluded | Node stream API |
| [L869](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L869) | `pipeToNodeWritable › serverPrefetch` | Excluded | Node stream API |
| [L888](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L888) | `pipeToNodeWritable › serverPrefetch w/ async setup` | Excluded | Node stream API |
| [L909](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L909) | `pipeToNodeWritable › error handling w/ async setup` | Excluded | Node stream API |
| [L945](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L945) | `pipeToNodeWritable › effect onInvalidate does not error` | Excluded | Node stream API |
| [L957](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L957) | `pipeToNodeWritable › assets should be resolved correctly` | Excluded | Node stream API |
| [L985](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L985) | `pipeToNodeWritable › onServerPrefetch` | Excluded | Node stream API |
| [L1005](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L1005) | `pipeToNodeWritable › multiple onServerPrefetch` | Excluded | Node stream API |
| [L1037](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L1037) | `pipeToNodeWritable › onServerPrefetch are run in parallel` | Excluded | Node stream API |
| [L1066](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L1066) | `pipeToNodeWritable › onServerPrefetch with serverPrefetch option` | Excluded | Node stream API |
| [L1097](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L1097) | `pipeToNodeWritable › mixed in serverPrefetch` | Excluded | Node stream API |
| [L1120](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L1120) | `pipeToNodeWritable › many serverPrefetch` | Excluded | Node stream API |
| [L1155](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L1155) | `pipeToNodeWritable › onServerPrefetch throwing error` | Excluded | Node stream API |
| [L1191](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts#L1191) | `pipeToNodeWritable › computed reactivity during SSR with onServerPrefetch` | Excluded | Node stream API |

## server-renderer/ssrAttrFallthrough.spec.ts

<!-- spec cbb9e0c5a2fddd431a26492d0f44a84b515dd5637bc642f10551f3627d097571 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L5](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrAttrFallthrough.spec.ts#L5) | `ssr: attr fallthrough › basic` | Passing | `InheritanceBasic` |
| [L17](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrAttrFallthrough.spec.ts#L17) | `ssr: attr fallthrough › with v-if` | Passing | `InheritanceBranch` |
| [L35](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrAttrFallthrough.spec.ts#L35) | `ssr: attr fallthrough › with v-model` | Unsupported | v-model on root input |
| [L49](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrAttrFallthrough.spec.ts#L49) | `ssr: attr fallthrough › with v-bind` | Unsupported | General object spreads |
| [L63](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrAttrFallthrough.spec.ts#L63) | `ssr: attr fallthrough › nested fallthrough` | Passing | `InheritanceForwarding` |

## server-renderer/ssrCompilerOptions.spec.ts

<!-- spec af0b2713111ab7db7485ad8737b54898a2c73a6fe0983b9d9d10535ebc1e2312 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L5](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrCompilerOptions.spec.ts#L5) | `ssr: compiler options › config.isCustomElement (deprecated)` | Excluded | Deprecated compiler options |
| [L13](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrCompilerOptions.spec.ts#L13) | `ssr: compiler options › config.compilerOptions.isCustomElement` | Unsupported | Runtime compiler options |
| [L21](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrCompilerOptions.spec.ts#L21) | `ssr: compiler options › component.compilerOptions.isCustomElement` | Unsupported | Runtime compiler options |
| [L39](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrCompilerOptions.spec.ts#L39) | `ssr: compiler options › component.delimiters (deprecated)` | Excluded | Deprecated compiler options |
| [L47](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrCompilerOptions.spec.ts#L47) | `ssr: compiler options › config.compilerOptions.delimiters` | Unsupported | Runtime compiler options |
| [L55](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrCompilerOptions.spec.ts#L55) | `ssr: compiler options › component.compilerOptions.delimiters` | Unsupported | Runtime compiler options |
| [L71](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrCompilerOptions.spec.ts#L71) | `ssr: compiler options › compilerOptions.whitespace` | Unsupported | Runtime compiler options |
| [L89](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrCompilerOptions.spec.ts#L89) | `ssr: compiler options › caching with compilerOptions` | Excluded | Runtime compiler cache |
| [L117](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrCompilerOptions.spec.ts#L117) | `ssr: compiler options › caching with isCustomElement` | Excluded | Runtime compiler cache |

## server-renderer/ssrComputed.spec.ts

<!-- spec 0ec2700d7e707cf99618984931466cda9a5f6ddce125017d8e63d0ee1a760eb8 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L12](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrComputed.spec.ts#L12) | `computed reactivity during SSR` | Unsupported | Reactive mutations during SSR |
| [L51](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrComputed.spec.ts#L51) | `computed mutation during render` | Unsupported | Reactive mutations during SSR |

## server-renderer/ssrDirectives.spec.ts

<!-- spec b77ab0b1cd0dda314baa040af001e9aec9220faf84570bee813a9dd5cddd5875 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L20](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L20) | `ssr: directives › template v-show › basic` | Unsupported | v-show rendering |
| [L38](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L38) | `ssr: directives › template v-show › with static style` | Unsupported | v-show rendering |
| [L48](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L48) | `ssr: directives › template v-show › with dynamic style` | Unsupported | v-show rendering |
| [L59](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L59) | `ssr: directives › template v-show › with static + dynamic style` | Unsupported | v-show rendering |
| [L72](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L72) | `ssr: directives › template v-model › text` | Unsupported | v-model rendering |
| [L83](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L83) | `ssr: directives › template v-model › radio` | Unsupported | v-model rendering |
| [L113](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L113) | `ssr: directives › template v-model › select` | Unsupported | v-model rendering |
| [L137](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L137) | `ssr: directives › template v-model › checkbox` | Unsupported | v-model rendering |
| [L175](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L175) | `ssr: directives › template v-model › textarea` | Unsupported | v-model rendering |
| [L186](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L186) | `ssr: directives › template v-model › dynamic type` | Unsupported | v-model rendering |
| [L251](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L251) | `ssr: directives › template v-model › with v-bind` | Unsupported | v-model rendering |
| [L267](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L267) | `ssr: directives › template with v-text / v-html › element with v-html` | Unsupported | Text and HTML directives |
| [L278](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L278) | `ssr: directives › template with v-text / v-html › textarea with v-text` | Unsupported | Text and HTML directives |
| [L289](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L289) | `ssr: directives › template with v-text / v-html › textarea with v-html` | Unsupported | Text and HTML directives |
| [L302](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L302) | `ssr: directives › vnode v-show › basic` | Excluded | Direct VNode directive rendering |
| [L324](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L324) | `ssr: directives › vnode v-show › with merge` | Excluded | Direct VNode directive rendering |
| [L345](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L345) | `ssr: directives › vnode v-model › text` | Excluded | Direct VNode directive rendering |
| [L357](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L357) | `ssr: directives › vnode v-model › radio` | Excluded | Direct VNode directive rendering |
| [L385](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L385) | `ssr: directives › vnode v-model › checkbox` | Excluded | Direct VNode directive rendering |
| [L439](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L439) | `ssr: directives › vnode v-model dynamic › text` | Excluded | Direct VNode directive rendering |
| [L451](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L451) | `ssr: directives › vnode v-model dynamic › radio` | Excluded | Direct VNode directive rendering |
| [L479](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L479) | `ssr: directives › vnode v-model dynamic › checkbox` | Excluded | Direct VNode directive rendering |
| [L532](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L532) | `ssr: directives › custom directive w/ getSSRProps (vdom)` | Unsupported | Custom directive SSR hooks |
| [L553](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L553) | `ssr: directives › custom directive w/ getSSRProps (optimized)` | Unsupported | Custom directive SSR hooks |
| [L585](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L585) | `ssr: directives › custom directive w/ getSSRProps (expose)` | Unsupported | Custom directive SSR hooks |

## server-renderer/ssrDynamicComponent.spec.ts

<!-- spec ade0e37f69b4078277bb944e5a12a194d61237f58fcbda84084d4120f054dff6 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L5](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDynamicComponent.spec.ts#L5) | `ssr: dynamic component › resolved to component` | Unsupported | Dynamic component resolution |
| [L20](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDynamicComponent.spec.ts#L20) | `ssr: dynamic component › resolved to component with v-show` | Unsupported | Dynamic component resolution |
| [L37](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDynamicComponent.spec.ts#L37) | `ssr: dynamic component › resolve to element` | Unsupported | Dynamic component resolution |
| [L47](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDynamicComponent.spec.ts#L47) | `ssr: dynamic component › resolve to component vnode` | Unsupported | Dynamic component resolution |
| [L66](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrDynamicComponent.spec.ts#L66) | `ssr: dynamic component › resolve to element vnode` | Unsupported | Dynamic component resolution |

## server-renderer/ssrInterpolate.spec.ts

<!-- spec db2eff7c98e5192c5725d91cb21e78824a6d4dee2da38c0402615ec217ea9ac7 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L4](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrInterpolate.spec.ts#L4) | `ssr: interpolate` | Unsupported | Object and array display |

## server-renderer/ssrRenderAttrs.spec.ts

<!-- spec a08e651f1b4c203bdbf473d9dd43ee188f25a4ba9102951bfe39baa9bdcb7f84 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L10](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L10) | `ssr: renderAttrs › ignore reserved props` | Passing | `ElementOmitted` |
| [L22](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L22) | `ssr: renderAttrs › normal attrs` | Passing | `RenderAttrsNormal` |
| [L31](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L31) | `ssr: renderAttrs › empty value attrs` | Passing | `RenderAttrsEmpty` |
| [L39](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L39) | `ssr: renderAttrs › escape attrs` | Passing | `RenderAttrsEscaped` |
| [L47](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L47) | `ssr: renderAttrs › boolean attrs` | Unsupported | Boolean attribute coercion from numbers |
| [L58](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L58) | `ssr: renderAttrs › ignore falsy values` | Passing | `RenderAttrsFalsy` |
| [L68](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L68) | `ssr: renderAttrs › ignore non-renderable values` | Unsupported | Arbitrary objects and functions in attributes |
| [L78](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L78) | `ssr: renderAttrs › props to attrs` | Passing | `RenderAttrsNames` |
| [L87](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L87) | `ssr: renderAttrs › preserve name on custom element` | Unsupported | Custom element casing |
| [L98](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L98) | `ssr: renderAttrs › preserve name on svg elements` | Unsupported | SVG name preservation |
| [L111](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L111) | `ssr: renderAttr › basic` | Passing | `RenderAttrsDirect` |
| [L115](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L115) | `ssr: renderAttr › null and undefined` | Passing | `RenderAttrsNullable` |
| [L120](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L120) | `ssr: renderAttr › escape` | Passing | `RenderAttrsDirectEscape` |
| [L128](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L128) | `ssr: renderClass › via renderProps` | Passing | `RenderAttrsClassArray` |
| [L136](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L136) | `ssr: renderClass › standalone` | Passing | `RenderAttrsClassValues` |
| [L143](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L143) | `ssr: renderClass › escape class values` | Passing | `RenderAttrsClassString` |
| [L147](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L147) | `ssr: renderClass › className` | Unsupported | Array passed as className |
| [L162](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L162) | `ssr: renderStyle › via renderProps` | Passing | `RenderAttrsStyleObject` |
| [L174](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L174) | `ssr: renderStyle › standalone` | Passing | `RenderAttrsStyleValues` |
| [L189](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L189) | `ssr: renderStyle › number handling` | Passing | `RenderAttrsStyleNumbers` |
| [L198](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L198) | `ssr: renderStyle › escape inline CSS` | Passing | `RenderAttrsStyleEscape` |
| [L207](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L207) | `ssr: renderStyle › useCssVars handling` | Unsupported | SFC style variable normalization |

## server-renderer/ssrRenderList.spec.ts

<!-- spec 0af73b47ed5129247bf2d50ee8a78a180c81c58b82606a0fea1048f1e047bf12 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L10](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderList.spec.ts#L10) | `ssr: renderList › should render items in an array` | Unsupported | Primitive arrays with index alias |
| [L17](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderList.spec.ts#L17) | `ssr: renderList › should render characters of a string` | Unsupported | String iteration |
| [L22](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderList.spec.ts#L22) | `ssr: renderList › should render integers 1 through N when given a number N` | Unsupported | Numeric ranges |
| [L27](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderList.spec.ts#L27) | `ssr: renderList › should warn when given a non-integer N` | Unsupported | Range validation |
| [L34](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderList.spec.ts#L34) | `ssr: renderList › should render properties in an object` | Unsupported | Object iteration |
| [L41](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderList.spec.ts#L41) | `ssr: renderList › should render an item for entry in an iterable` | Unsupported | Iterable protocol |
| [L54](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderList.spec.ts#L54) | `ssr: renderList › should not render items when source is undefined` | Unsupported | Undefined list source |

## server-renderer/ssrScopeId.spec.ts

<!-- spec 23a9bb335ad659be77e51c0f77e776d9d7fa1c3ee65bde4f02285c38599a96b9 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L6](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrScopeId.spec.ts#L6) | `ssr: scopedId runtime behavior › id on component root` | Unsupported | Scoped CSS identifiers |
| [L24](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrScopeId.spec.ts#L24) | `ssr: scopedId runtime behavior › id and :slotted on component root` | Unsupported | Scoped CSS identifiers |
| [L75](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrScopeId.spec.ts#L75) | `ssr: scopedId runtime behavior › :slotted on forwarded slots` | Unsupported | Scoped CSS identifiers |
| [L159](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrScopeId.spec.ts#L159) | `ssr: scopedId runtime behavior › scopeId inheritance across ssr-compiled and on-ssr compiled parent chain` | Unsupported | Scoped CSS identifiers |
| [L184](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrScopeId.spec.ts#L184) | `ssr: scopedId runtime behavior › :slotted on forwarded slots on component` | Unsupported | Scoped CSS identifiers |

## server-renderer/ssrSlot.spec.ts

<!-- spec e9d2fe58d5729c9ddfa5caadec7f4328b321bd50d157cd7dd26c73963371bdb9 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L11](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrSlot.spec.ts#L11) | `ssr: slot › text slot` | Passing | `SlotsText` |
| [L22](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrSlot.spec.ts#L22) | `ssr: slot › element slot` | Passing | `SlotsElement` |
| [L33](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrSlot.spec.ts#L33) | `ssr: slot › empty slot` | Passing | `SlotsPlaceholder` |
| [L48](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrSlot.spec.ts#L48) | `ssr: slot › empty slot (manual comments)` | Passing | `SlotsComment` |
| [L63](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrSlot.spec.ts#L63) | `ssr: slot › empty slot (multi-line comments)` | Passing | `SlotsMultiline` |
| [L78](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrSlot.spec.ts#L78) | `ssr: slot › multiple elements` | Passing | `SlotsSiblings` |
| [L89](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrSlot.spec.ts#L89) | `ssr: slot › fragment slot (template v-if)` | Passing | `SlotsFragmentText` |
| [L100](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrSlot.spec.ts#L100) | `ssr: slot › fragment slot (template v-if + multiple elements)` | Passing | `SlotsFragmentPair` |
| [L113](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrSlot.spec.ts#L113) | `ssr: slot › transition slot` | Unsupported | Transition slot |
| [L222](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrSlot.spec.ts#L222) | `ssr: slot › transition-group slot` | Unsupported | TransitionGroup slot |
| [L238](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrSlot.spec.ts#L238) | `ssr: slot › async component slot with v-if true` | Unsupported | Async component in slot |
| [L270](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrSlot.spec.ts#L270) | `ssr: slot › dynamic component slot` | Unsupported | Dynamic component in slot |

## server-renderer/ssrSuspense.spec.ts

<!-- spec 77a354624126dd8ece260293ba2630b52e23a6d2de6069c68048412eb1dc7fcd -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L17](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrSuspense.spec.ts#L17) | `SSR Suspense › content` | Unsupported | Suspense rendering |
| [L30](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrSuspense.spec.ts#L30) | `SSR Suspense › reject` | Unsupported | Suspense rendering |
| [L47](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrSuspense.spec.ts#L47) | `SSR Suspense › 2 components` | Unsupported | Suspense rendering |
| [L62](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrSuspense.spec.ts#L62) | `SSR Suspense › resolving component + rejecting component` | Unsupported | Suspense rendering |
| [L81](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrSuspense.spec.ts#L81) | `SSR Suspense › failing suspense in passing suspense` | Unsupported | Suspense rendering |
| [L106](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrSuspense.spec.ts#L106) | `SSR Suspense › passing suspense in failing suspense` | Unsupported | Suspense rendering |

## server-renderer/ssrTeleport.spec.ts

<!-- spec e1e9904df86f349930b0295fe607a542344c3a595dc782b04de4302e11bcec0e -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L8](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrTeleport.spec.ts#L8) | `ssrRenderTeleport › teleport rendering (compiled)` | Unsupported | Teleport rendering |
| [L35](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrTeleport.spec.ts#L35) | `ssrRenderTeleport › teleport rendering (compiled + disabled)` | Unsupported | Teleport rendering |
| [L64](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrTeleport.spec.ts#L64) | `ssrRenderTeleport › teleport rendering (vnode)` | Unsupported | Teleport rendering |
| [L82](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrTeleport.spec.ts#L82) | `ssrRenderTeleport › teleport rendering (vnode + disabled)` | Unsupported | Teleport rendering |
| [L103](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrTeleport.spec.ts#L103) | `ssrRenderTeleport › multiple teleports with same target` | Unsupported | Teleport rendering |
| [L127](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrTeleport.spec.ts#L127) | `ssrRenderTeleport › teleport inside async component` | Unsupported | Teleport rendering |
| [L146](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrTeleport.spec.ts#L146) | `ssrRenderTeleport › teleport inside async component (stream)` | Unsupported | Teleport rendering |

## server-renderer/ssrVModelHelpers.spec.ts

<!-- spec c7e5fb8e690cb84c7e08cc9ba88272634eeb1e6c906ffa3f16d38a35ed825539 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L8](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrVModelHelpers.spec.ts#L8) | `ssr: v-model helpers › ssrRenderDynamicModel` | Unsupported | Dynamic form model helpers |
| [L24](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrVModelHelpers.spec.ts#L24) | `ssr: v-model helpers › ssrGetDynamicModelProps` | Unsupported | Dynamic form model helpers |

## server-renderer/ssrWatch.spec.ts

<!-- spec efbee3080db5534752ccc1e43837722317f3cced74ab1910523fb5b21f2ebef7 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L14](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrWatch.spec.ts#L14) | `ssr: watch › should work w/ flush:sync` | Excluded | Reactive watchers during server rendering |
| [L39](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrWatch.spec.ts#L39) | `ssr: watch › should work with flush: sync and immediate: true` | Excluded | Reactive watchers during server rendering |
| [L69](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrWatch.spec.ts#L69) | `ssr: watch › should run once with immediate: true` | Excluded | Reactive watchers during server rendering |
| [L96](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrWatch.spec.ts#L96) | `ssr: watch › should run once with immediate: true and flush: post` | Excluded | Reactive watchers during server rendering |
| [L125](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrWatch.spec.ts#L125) | `ssr: watchEffect › should run with flush: sync` | Excluded | Reactive watchers during server rendering |
| [L154](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrWatch.spec.ts#L154) | `ssr: watchEffect › should run once with default flush (pre)` | Excluded | Reactive watchers during server rendering |
| [L177](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrWatch.spec.ts#L177) | `ssr: watchEffect › should not run for flush: post` | Excluded | Reactive watchers during server rendering |

## server-renderer/webStream.spec.ts

<!-- spec 6a19aa80c8836a4ed8a4019836170c51ac6910139e67a8d1a50d7e31daab6aae -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L15](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/webStream.spec.ts#L15) | `renderToWebStream` | Excluded | JavaScript Web Streams API |
| [L41](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/webStream.spec.ts#L41) | `pipeToWebWritable` | Excluded | JavaScript Web Streams API |
