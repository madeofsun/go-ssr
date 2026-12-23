# Vue 3.5.48 SSR compatibility

Each row represents one upstream test in its output mode. The line number links to Vue.
Node.js stream modes (`renderToNodeStream` and `pipeToNodeWritable`) are outside the
project scope. The matrix counts their shared tests once under `renderToString`.

Passing means a unique [local template](../packages/compiler-vue/tests/ssr-parity.test.ts) exercises
the behavior and must match Vue HTML in all four input states. Compiler rows compare
observable output. Vue itself checks JavaScript snapshots and internal helpers too.

Unsupported means the native subset lacks part of the behavior or an equivalent test.
Excluded means the case targets an API outside the native template compiler.
Run `npm run test:parity` to validate the mapping and execute the comparisons.
See the [roadmap](../ROADMAP.md) for the update procedure.

<!-- inventory 184b47dbeb72e5ebd8dee369602fa909f5070ffbc34542f8396d9864cce85cbf -->

## compiler-ssr/ssrComponent.spec.ts

<!-- spec 8b03cd54ee445c39bc717b6c4e4eb8c4b75317b6544368a73a608bf48290c0f0 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L4](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L4) | `ssr: components › basic` | Passing | `InheritanceComponent` |
| [L20](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L20) | `ssr: components › static style` | Passing | `StaticChildStyle` |
| [L37](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L37) | `ssr: components › event listeners` | Unsupported | Passing listeners to server code |
| [L50](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L50) | `ssr: components › dynamic component` | Passing | `DynamicChoice` |
| [L73](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L73) | `ssr: components › slots › implicit default slot` | Passing | `SlotsImplicit` |
| [L98](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L98) | `ssr: components › slots › explicit default slot` | Passing | `SlotsProps` |
| [L123](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L123) | `ssr: components › slots › empty attribute should not produce syntax error` | Passing | `SlotsEmptyAttribute` |
| [L128](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L128) | `ssr: components › slots › named slots` | Passing | `SlotsNamed` |
| [L166](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L166) | `ssr: components › slots › v-if slot` | Passing | `SlotsConditional` |
| [L199](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L199) | `ssr: components › slots › v-for slot` | Passing | `SlotRepeat` |
| [L234](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L234) | `ssr: components › slots › nested transform scoping in vnode branch` | Excluded | VNode branch code generation |
| [L309](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L309) | `ssr: components › slots › slot content with v-once` | Passing | `SlotsOnce` |
| [L337](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L337) | `ssr: components › slots › slot content with v-memo` | Passing | `SlotsMemo` |
| [L366](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L366) | `ssr: components › slots › built-in fallthroughs › transition` | Passing | `TransitionRoot` |
| [L377](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L377) | `ssr: components › slots › built-in fallthroughs › keep-alive` | Passing | `KeepAliveRoot` |
| [L392](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L392) | `ssr: components › slots › built-in fallthroughs › should push marker string if is slot root` | Passing | `TransitionMarker` |
| [L434](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L434) | `ssr: components › custom directive › basic` | Unsupported | Custom directives |
| [L449](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrComponent.spec.ts#L449) | `ssr: components › v-for slot without slot props and keyed child` | Passing | `SlotKeyedRepeated` |

## compiler-ssr/ssrElement.spec.ts

<!-- spec 46674b84f2c87ed2b6fddf18bd5064e5b63becce2e22121538d5876e4f9df299 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L6](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L6) | `ssr: element › basic elements` | Passing | `ElementSimple` |
| [L15](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L15) | `ssr: element › nested elements` | Passing | `ElementNested` |
| [L21](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L21) | `ssr: element › void element` | Passing | `ElementVoidTags` |
| [L26](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L26) | `ssr: element › children override › v-html` | Passing | `HtmlElement` |
| [L34](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L34) | `ssr: element › children override › v-text` | Passing | `ElementText` |
| [L42](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L42) | `ssr: element › children override › <textarea> with dynamic value` | Passing | `ElementTextarea` |
| [L51](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L51) | `ssr: element › children override › <textarea> with static value` | Passing | `ElementStaticTextarea` |
| [L57](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L57) | `ssr: element › children override › <textarea> with dynamic v-bind` | Passing | `TextareaDynamic` |
| [L75](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L75) | `ssr: element › children override › multiple _ssrInterpolate at parent and child import dependency once` | Excluded | JavaScript helper import count |
| [L97](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L97) | `ssr: element › children override › should pass tag to custom elements w/ dynamic v-bind` | Unsupported | Custom elements with object bindings |
| [L114](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L114) | `ssr: element › attrs › static attrs` | Passing | `ElementStaticAttrs` |
| [L120](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L120) | `ssr: element › attrs › ignore static key/ref` | Passing | `ElementStaticReserved` |
| [L126](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L126) | `ssr: element › attrs › ignore v-bind key/ref` | Passing | `ElementDynamicReserved` |
| [L132](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L132) | `ssr: element › attrs › v-bind:class` | Passing | `ElementDynamicClass` |
| [L141](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L141) | `ssr: element › attrs › static class + v-bind:class` | Passing | `ElementStaticFirst` |
| [L150](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L150) | `ssr: element › attrs › v-bind:class + static class` | Passing | `ElementDynamicFirst` |
| [L159](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L159) | `ssr: element › attrs › v-bind:style` | Passing | `ElementDynamicStyle` |
| [L168](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L168) | `ssr: element › attrs › static style` | Passing | `StaticElementStyle` |
| [L178](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L178) | `ssr: element › attrs › static style with escaping` | Passing | `StaticStyleEscape` |
| [L188](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L188) | `ssr: element › attrs › v-bind:style + static style` | Passing | `StaticAfterBound` |
| [L197](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L197) | `ssr: element › attrs › static style + v-bind:style` | Passing | `ElementBoundStyle` |
| [L206](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L206) | `ssr: element › attrs › v-bind:arg (boolean)` | Passing | `RenderAttrsNestedFlags` |
| [L215](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L215) | `ssr: element › attrs › v-bind:arg (non-boolean)` | Passing | `ElementBoundId` |
| [L224](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L224) | `ssr: element › attrs › v-bind:arg (hidden)` | Passing | `HiddenDirect` |
| [L238](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L238) | `ssr: element › attrs › v-bind:[arg]` | Unsupported | Dynamic attribute keys |
| [L267](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L267) | `ssr: element › attrs › v-bind="obj"` | Unsupported | Named record fields work, dynamic attribute keys in the same example remain unsupported |
| [L328](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L328) | `ssr: element › attrs › should ignore v-on` | Unsupported | Object forms of v-on and v-bind |
| [L343](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L343) | `ssr: element › attrs › static DOM prop names in <div className="card"/>` | Excluded | Use class or :class in shared templates |
| [L343](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L343) | `ssr: element › attrs › static DOM prop names in <label htmlFor="field"/>` | Passing | `StaticLabelFor` |
| [L343](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L343) | `ssr: element › attrs › static DOM prop names in <output htmlFor="field"/>` | Passing | `StaticOutputFor` |
| [L343](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L343) | `ssr: element › attrs › static DOM prop names in <form acceptCharset="utf-8"/>` | Passing | `StaticFormCharset` |
| [L343](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L343) | `ssr: element › attrs › static DOM prop names in <meta httpEquiv="refresh"/>` | Passing | `StaticMetaEquiv` |
| [L343](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L343) | `ssr: element › attrs › static DOM prop names in <div htmlFor="field"/>` | Passing | `StaticDivFor` |
| [L343](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L343) | `ssr: element › attrs › static DOM prop names in <svg className="icon"/>` | Excluded | Use class or :class in shared templates |
| [L355](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L355) | `ssr: element › attrs › static DOM prop names alongside bound attributes` | Excluded | Use class or :class in shared templates |
| [L369](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L369) | `ssr: element › attrs › static DOM prop names alongside bare attributes` | Passing | `StaticBareFor` |
| [L375](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L375) | `ssr: element › attrs › static DOM prop names on custom elements` | Excluded | Use class or :class in shared templates |
| [L387](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L387) | `ssr: element › custom directives › custom dir without children` | Unsupported | Custom directive compilation |
| [L397](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L397) | `ssr: element › custom directives › custom dir with children` | Unsupported | Custom directive compilation |
| [L406](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L406) | `ssr: element › custom directives › custom dir with normal attrs` | Unsupported | Custom directive compilation |
| [L417](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L417) | `ssr: element › custom directives › custom dir with v-bind` | Unsupported | Custom directive compilation |
| [L431](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L431) | `ssr: element › custom directives › custom dir with v-text` | Unsupported | Custom directive compilation |
| [L442](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L442) | `ssr: element › custom directives › custom dir with v-text and normal attrs` | Unsupported | Custom directive compilation |
| [L453](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L453) | `ssr: element › custom directives › mulptiple custom dirs with v-text` | Unsupported | Custom directive compilation |
| [L464](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L464) | `ssr: element › custom directives › custom dir with object v-bind` | Unsupported | Custom directive compilation |
| [L475](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L475) | `ssr: element › custom directives › custom dir with object v-bind + normal bindings` | Unsupported | Custom directive compilation |
| [L491](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L491) | `ssr: element › v-bind with Object.prototype member names` | Unsupported | Object prototype names in HTML bindings |
| [L491](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L491) | `ssr: element › v-bind.attr with Object.prototype member names` | Unsupported | Object prototype names in HTML bindings |
| [L515](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L515) | `ssr: element › SVG attribute casing › passes the tag when merging props` | Passing | `SvgMerged` |
| [L524](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L524) | `ssr: element › SVG attribute casing › passes the tag for title in the SVG namespace` | Passing | `SvgTitle` |
| [L533](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrElement.spec.ts#L533) | `ssr: element › SVG attribute casing › passes the tag for directive transforms with dynamic keys` | Unsupported | Custom directive compilation |

## compiler-ssr/ssrFallthroughAttrs.spec.ts

<!-- spec a6f2819f77e14884161d4179e24f20f1bf174d15702e9ce728d7577b788bc21d -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L4](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrFallthroughAttrs.spec.ts#L4) | `ssr: attrs fallthrough › basic` | Passing | `InheritanceSingle` |
| [L14](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrFallthroughAttrs.spec.ts#L14) | `ssr: attrs fallthrough › with static style` | Passing | `StaticRootStyle` |
| [L25](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrFallthroughAttrs.spec.ts#L25) | `ssr: attrs fallthrough › with comments` | Unsupported | Preserving authored root comments |
| [L36](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrFallthroughAttrs.spec.ts#L36) | `ssr: attrs fallthrough › should not inject to non-single-root if branches` | Passing | `InheritanceFragment` |
| [L51](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrFallthroughAttrs.spec.ts#L51) | `ssr: attrs fallthrough › fallthrough component content (root with comments)` | Unsupported | Transition with root comments |
| [L63](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrFallthroughAttrs.spec.ts#L63) | `ssr: attrs fallthrough › fallthrough component content (with whitespace: 'preserve')` | Unsupported | Preserve whitespace option |
| [L87](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrFallthroughAttrs.spec.ts#L87) | `ssr: attrs fallthrough › should not inject to fallthrough component content if not root` | Passing | `TransitionNested` |

## compiler-ssr/ssrInjectCssVars.spec.ts

<!-- spec c7efa65fb6022c3de3a3081cc51524ab7c05592331556d1158ab956dec886e48 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L5](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrInjectCssVars.spec.ts#L5) | `ssr: inject <style vars> › basic` | Excluded | SFC CSS v-bind() is forbidden. Use CSS custom properties with :style |
| [L21](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrInjectCssVars.spec.ts#L21) | `ssr: inject <style vars> › fragment` | Excluded | SFC CSS v-bind() is forbidden. Use CSS custom properties with :style |
| [L40](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrInjectCssVars.spec.ts#L40) | `ssr: inject <style vars> › passing on to components` | Excluded | SFC CSS v-bind() is forbidden. Use CSS custom properties with :style |
| [L60](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrInjectCssVars.spec.ts#L60) | `ssr: inject <style vars> › v-if branches` | Excluded | SFC CSS v-bind() is forbidden. Use CSS custom properties with :style |
| [L84](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrInjectCssVars.spec.ts#L84) | `ssr: inject <style vars> › w/ suspense` | Excluded | SFC CSS v-bind() is forbidden. Use CSS custom properties with :style |
| [L116](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrInjectCssVars.spec.ts#L116) | `ssr: inject <style vars> › inject helpers` | Excluded | SFC CSS v-bind() is forbidden. Use CSS custom properties with :style |
| [L137](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrInjectCssVars.spec.ts#L137) | `ssr: inject <style vars> › v-for` | Excluded | SFC CSS v-bind() is forbidden. Use CSS custom properties with :style |
| [L161](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrInjectCssVars.spec.ts#L161) | `ssr: inject <style vars> › template v-for` | Excluded | SFC CSS v-bind() is forbidden. Use CSS custom properties with :style |
| [L185](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrInjectCssVars.spec.ts#L185) | `ssr: inject <style vars> › w/ keep-alive` | Excluded | SFC CSS v-bind() is forbidden. Use CSS custom properties with :style |
| [L201](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrInjectCssVars.spec.ts#L201) | `ssr: inject <style vars> › w/ teleport` | Excluded | SFC CSS v-bind() is forbidden. Use CSS custom properties with :style |
| [L225](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrInjectCssVars.spec.ts#L225) | `ssr: inject <style vars> › w/ transition` | Excluded | SFC CSS v-bind() is forbidden. Use CSS custom properties with :style |
| [L241](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrInjectCssVars.spec.ts#L241) | `ssr: inject <style vars> › w/ transition and v-if branches` | Excluded | SFC CSS v-bind() is forbidden. Use CSS custom properties with :style |
| [L260](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrInjectCssVars.spec.ts#L260) | `ssr: inject <style vars> › w/ transition inside keep-alive` | Excluded | SFC CSS v-bind() is forbidden. Use CSS custom properties with :style |

## compiler-ssr/ssrPortal.spec.ts

<!-- spec cc4082b12534e3e2fc9f5854ee331860cd5225d54fa57f48b7ec4908dbce3e0e -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L4](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrPortal.spec.ts#L4) | `ssr compile: teleport › should work` | Passing | `TeleportTarget` |
| [L17](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrPortal.spec.ts#L17) | `ssr compile: teleport › disabled prop handling` | Passing | `TeleportDisabled` |

## compiler-ssr/ssrScopeId.spec.ts

<!-- spec 540fec1957d0b572685246c49e1b0eec182fe5305d4771a5fa63a9f75fa069f2 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L6](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrScopeId.spec.ts#L6) | `ssr: scopeId › basic` | Passing | `ScopeBasic` |
| [L21](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrScopeId.spec.ts#L21) | `ssr: scopeId › inside slots (only text)` | Passing | `ScopeText` |
| [L51](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrScopeId.spec.ts#L51) | `ssr: scopeId › inside slots (with elements)` | Passing | `ScopeElements` |
| [L80](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrScopeId.spec.ts#L80) | `ssr: scopeId › nested slots` | Passing | `ScopeNested` |
| [L129](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrScopeId.spec.ts#L129) | `ssr: scopeId › scopeId is correctly transform to scope attribute of transition-group ` | Unsupported | TransitionGroup scope IDs |

## compiler-ssr/ssrSlotOutlet.spec.ts

<!-- spec af975c50e906924f13433fbc6b9852477aebf2dafcbc948b6329148c71f3446e -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L5](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrSlotOutlet.spec.ts#L5) | `ssr: <slot> › basic` | Passing | `SlotsOutlet` |
| [L15](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrSlotOutlet.spec.ts#L15) | `ssr: <slot> › with name` | Passing | `SlotsNamedOutlet` |
| [L25](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrSlotOutlet.spec.ts#L25) | `ssr: <slot> › with dynamic name` | Passing | `SlotsDynamicOutlet` |
| [L35](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrSlotOutlet.spec.ts#L35) | `ssr: <slot> › with props` | Passing | `SlotsNamedProps` |
| [L49](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrSlotOutlet.spec.ts#L49) | `ssr: <slot> › with fallback` | Passing | `SlotsFallback` |
| [L62](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrSlotOutlet.spec.ts#L62) | `ssr: <slot> › with scopeId` | Passing | `ScopeOutlet` |
| [L76](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrSlotOutlet.spec.ts#L76) | `ssr: <slot> › with scopeId + slotted:false` | Passing | `ScopePlain` |
| [L91](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrSlotOutlet.spec.ts#L91) | `ssr: <slot> › with forwarded scopeId` | Passing | `ScopeOutletChain` |
| [L119](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrSlotOutlet.spec.ts#L119) | `ssr: <slot> › inside transition` | Passing | `SlotInsideTransition` |
| [L131](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrSlotOutlet.spec.ts#L131) | `ssr: <slot> › inside transition-group` | Passing | `SlotInsideGroup` |
| [L147](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrSlotOutlet.spec.ts#L147) | `ssr: <slot> › with v-if inside transition` | Passing | `SlotIfTransition` |

## compiler-ssr/ssrSuspense.spec.ts

<!-- spec 5af901a19c00e96eb9d9cd50fc43ed73f7024e5561db30bef5186e2e0e86c708 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L4](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrSuspense.spec.ts#L4) | `ssr compile: suspense › implicit default` | Passing | `SuspenseImplicit` |
| [L22](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrSuspense.spec.ts#L22) | `ssr compile: suspense › explicit slots` | Passing | `SuspenseExplicit` |

## compiler-ssr/ssrText.spec.ts

<!-- spec b4a57ab219d916b6cc7b5bfbd1c69f6108f99be1f1349b98e3b5235dbf180048 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L5](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrText.spec.ts#L5) | `ssr: text › static text` | Passing | `TextLiteral` |
| [L9](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrText.spec.ts#L9) | `ssr: text › static text with template string special chars` | Passing | `TextEncoded` |
| [L15](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrText.spec.ts#L15) | `ssr: text › static text with char escape` | Passing | `TextSlash` |
| [L24](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrText.spec.ts#L24) | `ssr: text › comments` | Unsupported | Preserving authored comments |
| [L30](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrText.spec.ts#L30) | `ssr: text › static text escape` | Passing | `TextEntities` |
| [L36](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrText.spec.ts#L36) | `ssr: text › nested elements with static text` | Passing | `TextNested` |
| [L44](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrText.spec.ts#L44) | `ssr: text › interpolation` | Passing | `TextInline` |
| [L54](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrText.spec.ts#L54) | `ssr: text › nested elements with interpolation` | Passing | `TextBindings` |

## compiler-ssr/ssrTransition.spec.ts

<!-- spec d8729b5f46f2a4c6c22cb50b07839a19f45733e16d3d0003b4b80bce52607ec6 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L4](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrTransition.spec.ts#L4) | `transition › basic` | Passing | `TransitionBasic` |
| [L15](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrTransition.spec.ts#L15) | `transition › with appear` | Passing | `TransitionAppear` |

## compiler-ssr/ssrTransitionGroup.spec.ts

<!-- spec 5bc5b4dbe079574334843447552ea815bb5c04e13f5b0e93bac7c56f1e62ff68 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L6](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrTransitionGroup.spec.ts#L6) | `transition-group › basic` | Passing | `GroupFragment` |
| [L23](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrTransitionGroup.spec.ts#L23) | `transition-group › with static tag` | Passing | `GroupTag` |
| [L42](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrTransitionGroup.spec.ts#L42) | `transition-group › with static tag + v-if comment` | Passing | `GroupIf` |
| [L64](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrTransitionGroup.spec.ts#L64) | `transition-group › with static tag + comment` | Passing | `GroupComment` |
| [L82](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrTransitionGroup.spec.ts#L82) | `transition-group › with dynamic tag` | Unsupported | TransitionGroup rendering |
| [L104](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrTransitionGroup.spec.ts#L104) | `transition-group › with dynamic tag shorthand` | Unsupported | TransitionGroup rendering |
| [L126](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrTransitionGroup.spec.ts#L126) | `transition-group › with multi fragments children` | Passing | `GroupMulti` |
| [L154](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrTransitionGroup.spec.ts#L154) | `transition-group › attribute fallthrough` | Passing | `GroupAttrs` |

## compiler-ssr/ssrVFor.spec.ts

<!-- spec 93288dc5bd7b31e145ec1c48526789c6082669657cfe83862e55555c9421e2bf -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L4](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVFor.spec.ts#L4) | `ssr: v-for › basic` | Passing | `VForBasic` |
| [L18](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVFor.spec.ts#L18) | `ssr: v-for › nested content` | Passing | `VForContent` |
| [L33](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVFor.spec.ts#L33) | `ssr: v-for › nested v-for` | Passing | `VForIndices` |
| [L61](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVFor.spec.ts#L61) | `ssr: v-for › template v-for (text)` | Passing | `VForText` |
| [L76](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVFor.spec.ts#L76) | `ssr: v-for › template v-for (single element)` | Passing | `VForSingle` |
| [L93](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVFor.spec.ts#L93) | `ssr: v-for › template v-for (multi element)` | Passing | `VForMulti` |
| [L115](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVFor.spec.ts#L115) | `ssr: v-for › render loop args should not be prefixed` | Passing | `VForFields` |

## compiler-ssr/ssrVIf.spec.ts

<!-- spec f0808bce366f300229bc4a37b6bd715d7ddcba686c054930fc433256360f566a -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L4](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVIf.spec.ts#L4) | `ssr: v-if › basic` | Passing | `VIfPlaceholder` |
| [L18](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVIf.spec.ts#L18) | `ssr: v-if › with nested content` | Passing | `VIfNested` |
| [L33](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVIf.spec.ts#L33) | `ssr: v-if › v-if + v-else` | Passing | `VIfAlternate` |
| [L48](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVIf.spec.ts#L48) | `ssr: v-if › v-if + v-else-if` | Passing | `VIfPartial` |
| [L65](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVIf.spec.ts#L65) | `ssr: v-if › v-if + v-else-if + v-else` | Passing | `VIfBranches` |
| [L82](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVIf.spec.ts#L82) | `ssr: v-if › <template v-if> (text)` | Passing | `VIfText` |
| [L96](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVIf.spec.ts#L96) | `ssr: v-if › <template v-if> (single element)` | Passing | `VIfSingle` |
| [L112](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVIf.spec.ts#L112) | `ssr: v-if › <template v-if> (multiple element)` | Passing | `VIfPair` |
| [L128](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVIf.spec.ts#L128) | `ssr: v-if › <template v-if> (with v-for inside)` | Passing | `VIfList` |
| [L148](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVIf.spec.ts#L148) | `ssr: v-if › <template v-if> + normal v-else` | Passing | `VIfMulti` |

## compiler-ssr/ssrVModel.spec.ts

<!-- spec 72f4d9384553087b96bf20fb5041be3e94ff22a5f0d2fcd67ffca0f782009618 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L9](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L9) | `ssr: v-model › <input> (text types)` | Passing | `ModelText` |
| [L37](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L37) | `ssr: v-model › <select v-model>` | Passing | `ModelOptions` |
| [L298](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L298) | `ssr: v-model › <input type="radio">` | Passing | `ModelRadio` |
| [L314](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L314) | `ssr: v-model › <input type="checkbox">` | Passing | `ModelCheck` |
| [L376](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L376) | `ssr: v-model › <textarea>` | Passing | `ModelArea` |
| [L391](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L391) | `ssr: v-model › <input :type="x">` | Passing | `ModelDynamic` |
| [L442](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L442) | `ssr: v-model › dynamic type with true-value="yes"` | Passing | `CheckboxLiteralTruth` |
| [L442](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L442) | `ssr: v-model › dynamic type with :true-value="trueValue"` | Passing | `CheckboxBoundTruth` |
| [L442](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L442) | `ssr: v-model › dynamic type with :true-value="undefined"` | Passing | `CheckboxAbsentTruth` |
| [L455](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L455) | `ssr: v-model › <input v-bind="obj">` | Passing | `SpreadInput` |
| [L494](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L494) | `ssr: v-model › custom element › text type` | Unsupported | Custom element model and compiler options |
| [L504](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L504) | `ssr: v-model › custom element › type="checkbox"` | Unsupported | Custom element model and compiler options |
| [L516](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L516) | `ssr: v-model › custom element › :type="x"` | Unsupported | Custom element model and compiler options |
| [L528](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L528) | `ssr: v-model › custom element › v-bind="obj"` | Unsupported | Custom element model and compiler options |
| [L539](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L539) | `ssr: v-model › custom element › custom dir without children and without v-model` | Unsupported | Custom directive compilation |
| [L546](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L546) | `ssr: v-model › custom element › custom dir without children` | Unsupported | Custom directive compilation |
| [L554](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L554) | `ssr: v-model › custom element › custom dir with v-text` | Unsupported | Custom directive compilation |
| [L564](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L564) | `ssr: v-model › custom element › custom dir with children` | Unsupported | Custom directive compilation |
| [L574](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVModel.spec.ts#L574) | `ssr: v-model › custom element › still errors on other native elements` | Unsupported | Compiler diagnostics for unsupported model targets |

## compiler-ssr/ssrVShow.spec.ts

<!-- spec f96d8e3c8a33b443a90f4a9557763487eaccdcbef67d68f20031bcb897125ace -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L8](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVShow.spec.ts#L8) | `ssr: v-show › basic as root` | Passing | `ShowRoot` |
| [L21](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVShow.spec.ts#L21) | `ssr: v-show › basic` | Passing | `ShowChild` |
| [L36](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVShow.spec.ts#L36) | `ssr: v-show › with static style` | Passing | `ShowStatic` |
| [L54](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVShow.spec.ts#L54) | `ssr: v-show › with dynamic style` | Passing | `ShowDynamic` |
| [L73](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVShow.spec.ts#L73) | `ssr: v-show › with static + dynamic style` | Passing | `ShowMixed` |
| [L95](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVShow.spec.ts#L95) | `ssr: v-show › with style + display` | Passing | `ShowDisplay` |
| [L113](https://github.com/vuejs/core/blob/v3.5.48/packages/compiler-ssr/__tests__/ssrVShow.spec.ts#L113) | `ssr: v-show › with v-bind` | Passing | `SpreadShow` |

## server-renderer/render.spec.ts

<!-- spec a1bfa4762664f8a7a52a8eb0e7fd12c8c238005a9fa05185604c23fc85041efa -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L70](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L70) | `renderToString › should apply app context` | Excluded | Runtime app context and component lookup |
| [L84](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L84) | `renderToString › warnings should be suppressed by app.config.warnHandler` | Excluded | Vue warning handler |
| [L97](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L97) | `renderToString › components › vnode components` | Excluded | JavaScript render functions and VNodes |
| [L112](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L112) | `renderToString › components › option components returning render from setup` | Excluded | JavaScript render functions and VNodes |
| [L125](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L125) | `renderToString › components › setup components returning render from setup` | Excluded | JavaScript render functions and VNodes |
| [L138](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L138) | `renderToString › components › components using defineComponent with extends option` | Excluded | Options API extends |
| [L157](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L157) | `renderToString › components › components using defineComponent with mixins option` | Excluded | Options API mixins |
| [L178](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L178) | `renderToString › components › optimized components` | Excluded | Handwritten JavaScript ssrRender |
| [L193](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L193) | `renderToString › components › nested vnode components` | Excluded | JavaScript render functions and VNodes |
| [L212](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L212) | `renderToString › components › nested optimized components` | Excluded | Handwritten JavaScript ssrRender |
| [L233](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L233) | `renderToString › components › nested template components` | Passing | `InheritanceNested` |
| [L246](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L246) | `renderToString › components › template components with dynamic class attribute after static` | Passing | `MergeAfter` |
| [L255](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L255) | `renderToString › components › template components with dynamic class attribute before static` | Passing | `MergeBefore` |
| [L264](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L264) | `renderToString › components › mixing optimized / vnode / template components` | Excluded | JavaScript render functions and VNodes |
| [L322](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L322) | `renderToString › components › async components` | Passing | `AsyncSetup` |
| [L348](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L348) | `renderToString › components › parallel async components` | Unsupported | Parallel asynchronous components |
| [L403](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L403) | `renderToString › slots › nested components with optimized slots` | Excluded | Handwritten JavaScript slot functions |
| [L468](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L468) | `renderToString › slots › nested components with vnode slots` | Excluded | JavaScript render functions and VNodes |
| [L514](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L514) | `renderToString › slots › nested components with template slots` | Passing | `SlotsNestedProps` |
| [L532](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L532) | `renderToString › slots › nested render fn components with template slots` | Excluded | JavaScript render functions and VNodes |
| [L559](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L559) | `renderToString › slots › template slots forwarding` | Passing | `SlotsForwarding` |
| [L579](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L579) | `renderToString › slots › template slots forwarding, empty slot` | Passing | `SlotsForwardEmpty` |
| [L600](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L600) | `renderToString › slots › template slots forwarding, empty slot w/ fallback` | Passing | `SlotsAbsentForward` |
| [L623](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L623) | `renderToString › vnode element › props` | Excluded | JavaScript render functions and VNodes |
| [L631](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L631) | `renderToString › vnode element › text children` | Excluded | JavaScript render functions and VNodes |
| [L635](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L635) | `renderToString › vnode element › array children` | Excluded | JavaScript render functions and VNodes |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L650) | `renderToString › vnode element › void elements` | Excluded | JavaScript render functions and VNodes |
| [L654](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L654) | `renderToString › vnode element › innerHTML` | Excluded | JavaScript render functions and VNodes |
| [L671](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L671) | `renderToString › vnode element › textContent` | Excluded | JavaScript render functions and VNodes |
| [L688](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L688) | `renderToString › vnode element › textarea value` | Excluded | JavaScript render functions and VNodes |
| [L702](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L702) | `renderToString › vnode element › falsy content overrides: ""` | Excluded | Handwritten VNode props and children |
| [L702](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L702) | `renderToString › vnode element › falsy content overrides: 0` | Excluded | Handwritten VNode props and children |
| [L702](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L702) | `renderToString › vnode element › falsy content overrides: false` | Excluded | Handwritten VNode props and children |
| [L724](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L724) | `renderToString › vnode element › nullish content overrides preserve children: null` | Excluded | Handwritten VNode props and children |
| [L724](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L724) | `renderToString › vnode element › nullish content overrides preserve children: undefined` | Excluded | Handwritten VNode props and children |
| [L741](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L741) | `renderToString › vnode component › KeepAlive` | Excluded | JavaScript render functions and VNodes |
| [L748](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L748) | `renderToString › vnode component › Transition` | Excluded | JavaScript render functions and VNodes |
| [L759](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L759) | `renderToString › raw vnode types › Text` | Excluded | JavaScript render functions and VNodes |
| [L765](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L765) | `renderToString › raw vnode types › Comment` | Excluded | JavaScript render functions and VNodes |
| [L782](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L782) | `renderToString › raw vnode types › Static` | Excluded | JavaScript render functions and VNodes |
| [L792](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L792) | `renderToString › scopeId › basic` | Unsupported | Scope IDs on raw VNodes |
| [L802](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L802) | `renderToString › scopeId › with client-compiled vnode slots` | Unsupported | Scope IDs on client-compiled VNode slots |
| [L828](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L828) | `renderToString › integration w/ compiled template › render` | Passing | `InheritanceCompiled` |
| [L841](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L841) | `renderToString › integration w/ compiled template › static style` | Passing | `StaticSharedStyle` |
| [L879](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L879) | `renderToString › integration w/ compiled template › handle compiler errors` | Excluded | Runtime template compilation errors |
| [L892](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L892) | `renderToString › integration w/ compiled template › reset current instance after rendering error` | Excluded | Vue current instance after errors |
| [L912](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L912) | `renderToString › integration w/ compiled template › reset current instance after error in data` | Excluded | Options API error handling |
| [L930](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L930) | `renderToString › reset current instance after error in errorCaptured` | Excluded | Vue errorCaptured hook |
| [L956](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L956) | `renderToString › serverPrefetch` | Unsupported | Server prefetch lifecycle |
| [L975](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L975) | `renderToString › serverPrefetch w/ async setup` | Unsupported | Server prefetch lifecycle |
| [L996](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L996) | `renderToString › error handling w/ async setup` | Unsupported | Propagating setup errors to both parent and app handlers while rendering the failed child template |
| [L1032](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L1032) | `renderToString › effect onInvalidate does not error` | Excluded | Reactive effect invalidation |
| [L1044](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L1044) | `renderToString › assets should be resolved correctly` | Excluded | Runtime asset resolution |
| [L1072](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L1072) | `renderToString › onServerPrefetch` | Unsupported | Server prefetch lifecycle |
| [L1092](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L1092) | `renderToString › multiple onServerPrefetch` | Unsupported | Server prefetch lifecycle |
| [L1124](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L1124) | `renderToString › onServerPrefetch are run in parallel` | Unsupported | Server prefetch lifecycle |
| [L1153](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L1153) | `renderToString › onServerPrefetch with serverPrefetch option` | Unsupported | Server prefetch lifecycle |
| [L1184](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L1184) | `renderToString › mixed in serverPrefetch` | Excluded | Options API mixins |
| [L1207](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L1207) | `renderToString › many serverPrefetch` | Unsupported | Server prefetch lifecycle |
| [L1242](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L1242) | `renderToString › onServerPrefetch throwing error` | Unsupported | Server prefetch lifecycle |
| [L1278](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L1278) | `renderToString › async setup throwing error` | Unsupported | Async setup error propagation |
| [L1306](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L1306) | `renderToString › computed reactivity during SSR with onServerPrefetch` | Unsupported | Async prefetch with reactive mutation |
| [L1348](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L1348) | `renderToString › props modifiers in render attrs` | Excluded | Handwritten VNode props and children |
| [L1366](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L1366) | `renderToString › should propagate unhandled async setup errors` | Unsupported | Async setup error propagation |
| [L1381](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L1381) | `renderToString › should render nothing for a component whose async setup rejects` | Unsupported | Async setup error propagation |
| [L1400](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L1400) | `renderToString › should recover from synchronous onServerPrefetch errors` | Unsupported | Server prefetch lifecycle |
| [L1416](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L1416) | `renderToString › should handle async setup rejection while awaiting an earlier sibling` | Unsupported | Concurrent sibling error timing |
| [L1450](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L1450) | `renderToString › should handle render error while awaiting an earlier sibling` | Unsupported | Concurrent sibling error timing |
| [L1487](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L1487) | `renderToString › should stop sync watchers when async setup errors` | Excluded | Reactive watchers during server rendering |
| [L1514](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L1514) | `renderToString › should stop sync watchers registered after a failed render` | Excluded | Reactive watchers during server rendering |
| [L1569](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L1569) | `renderToString › watcher cleanup errors › after a successful render` | Excluded | Reactive watchers during server rendering |
| [L1581](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L1581) | `renderToString › watcher cleanup errors › should not mask the render error` | Excluded | Reactive watchers during server rendering |
| [L1603](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L1603) | `renderToString › watcher cleanup errors › for watchers registered after a failed render` | Excluded | Reactive watchers during server rendering |

## server-renderer/ssrAttrFallthrough.spec.ts

<!-- spec 679ea02f2d89b6c88af3e1725f9f873deace8626254690db9dfbb78664a3f489 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L5](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrAttrFallthrough.spec.ts#L5) | `ssr: attr fallthrough › basic` | Passing | `InheritanceBasic` |
| [L17](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrAttrFallthrough.spec.ts#L17) | `ssr: attr fallthrough › with v-if` | Passing | `InheritanceBranch` |
| [L35](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrAttrFallthrough.spec.ts#L35) | `ssr: attr fallthrough › with static style` | Passing | `StaticStyleBranches` |
| [L56](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrAttrFallthrough.spec.ts#L56) | `ssr: attr fallthrough › with v-model` | Passing | `ModelInherited` |
| [L70](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrAttrFallthrough.spec.ts#L70) | `ssr: attr fallthrough › with v-bind` | Passing | `SpreadFallthrough` |
| [L84](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrAttrFallthrough.spec.ts#L84) | `ssr: attr fallthrough › nested fallthrough` | Passing | `InheritanceForwarding` |
| [L100](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrAttrFallthrough.spec.ts#L100) | `ssr: attr fallthrough › Object.prototype method names on custom element root` | Unsupported | Custom element model and compiler options |
| [L114](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrAttrFallthrough.spec.ts#L114) | `ssr: attr fallthrough › SVG root preserves attribute casing` | Passing | `SvgInherited` |
| [L127](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrAttrFallthrough.spec.ts#L127) | `ssr: attr fallthrough › SVG child component preserves attribute casing` | Passing | `SvgPathChild` |
| [L140](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrAttrFallthrough.spec.ts#L140) | `ssr: attr fallthrough › HTML title normalizes boolean attributes` | Passing | `TitleBoolean` |

## server-renderer/ssrCompilerOptions.spec.ts

<!-- spec c0db001bb06efdf825d3e91f2c86034937748a1a0aaca1b317cf1ac6ae1712e4 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L5](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrCompilerOptions.spec.ts#L5) | `ssr: compiler options › config.isCustomElement (deprecated)` | Excluded | Deprecated compiler options |
| [L13](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrCompilerOptions.spec.ts#L13) | `ssr: compiler options › config.compilerOptions.isCustomElement` | Unsupported | Runtime compiler options |
| [L21](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrCompilerOptions.spec.ts#L21) | `ssr: compiler options › component.compilerOptions.isCustomElement` | Unsupported | Runtime compiler options |
| [L39](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrCompilerOptions.spec.ts#L39) | `ssr: compiler options › v-model on custom element` | Unsupported | Custom element model and compiler options |
| [L50](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrCompilerOptions.spec.ts#L50) | `ssr: compiler options › v-model on custom element with directive textContent` | Unsupported | Custom directive compilation |
| [L70](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrCompilerOptions.spec.ts#L70) | `ssr: compiler options › v-model on custom element with v-bind and directive innerHTML` | Unsupported | Custom element model and compiler options |
| [L90](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrCompilerOptions.spec.ts#L90) | `ssr: compiler options › component.delimiters (deprecated)` | Excluded | Deprecated compiler options |
| [L98](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrCompilerOptions.spec.ts#L98) | `ssr: compiler options › config.compilerOptions.delimiters` | Unsupported | Runtime compiler options |
| [L106](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrCompilerOptions.spec.ts#L106) | `ssr: compiler options › component.compilerOptions.delimiters` | Unsupported | Runtime compiler options |
| [L122](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrCompilerOptions.spec.ts#L122) | `ssr: compiler options › compilerOptions.whitespace` | Unsupported | Runtime compiler options |
| [L140](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrCompilerOptions.spec.ts#L140) | `ssr: compiler options › caching with compilerOptions` | Excluded | Runtime compiler cache |
| [L168](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrCompilerOptions.spec.ts#L168) | `ssr: compiler options › caching with isCustomElement` | Excluded | Runtime compiler cache |

## server-renderer/ssrComputed.spec.ts

<!-- spec 0ec2700d7e707cf99618984931466cda9a5f6ddce125017d8e63d0ee1a760eb8 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L12](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrComputed.spec.ts#L12) | `computed reactivity during SSR` | Unsupported | Reactive mutations during SSR |
| [L51](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrComputed.spec.ts#L51) | `computed mutation during render` | Unsupported | Reactive mutations during SSR |

## server-renderer/ssrDirectives.spec.ts

<!-- spec 62d4d11b21c5315bf3c76749c8caea39608808e579af5dddf45155744193ed0d -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L20](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L20) | `ssr: directives › template v-show › basic` | Passing | `ShowToggle` |
| [L38](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L38) | `ssr: directives › template v-show › with static style` | Passing | `ShowStaticRoot` |
| [L48](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L48) | `ssr: directives › template v-show › with dynamic style` | Passing | `ShowDynamicRoot` |
| [L59](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L59) | `ssr: directives › template v-show › with static + dynamic style` | Passing | `ShowMixedRoot` |
| [L72](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L72) | `ssr: directives › template v-model › text` | Passing | `ModelRoot` |
| [L83](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L83) | `ssr: directives › template v-model › radio` | Unsupported | Object-valued radio choices |
| [L113](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L113) | `ssr: directives › template v-model › select` | Passing | `ModelSelect` |
| [L137](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L137) | `ssr: directives › template v-model › checkbox` | Passing | `ModelChecks` |
| [L175](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L175) | `ssr: directives › template v-model › textarea` | Passing | `ModelAreaRoot` |
| [L186](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L186) | `ssr: directives › template v-model › dynamic type` | Passing | `ModelTypes` |
| [L251](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L251) | `ssr: directives › template v-model › with v-bind` | Passing | `SpreadRadio` |
| [L267](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L267) | `ssr: directives › template with v-text / v-html › element with v-html` | Passing | `HtmlAndText` |
| [L278](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L278) | `ssr: directives › template with v-text / v-html › textarea with v-text` | Passing | `TextareaText` |
| [L289](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L289) | `ssr: directives › template with v-text / v-html › textarea with v-html` | Passing | `HtmlTextarea` |
| [L302](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L302) | `ssr: directives › vnode v-show › basic` | Excluded | Direct VNode directive rendering |
| [L324](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L324) | `ssr: directives › vnode v-show › with merge` | Excluded | Direct VNode directive rendering |
| [L345](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L345) | `ssr: directives › vnode v-model › text` | Excluded | Direct VNode directive rendering |
| [L357](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L357) | `ssr: directives › vnode v-model › radio` | Excluded | Direct VNode directive rendering |
| [L385](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L385) | `ssr: directives › vnode v-model › checkbox` | Excluded | Direct VNode directive rendering |
| [L439](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L439) | `ssr: directives › vnode v-model dynamic › text` | Excluded | Direct VNode directive rendering |
| [L451](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L451) | `ssr: directives › vnode v-model dynamic › radio` | Excluded | Direct VNode directive rendering |
| [L479](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L479) | `ssr: directives › vnode v-model dynamic › checkbox` | Excluded | Direct VNode directive rendering |
| [L532](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L532) | `ssr: directives › custom directive w/ getSSRProps (vdom)` | Unsupported | Custom directive SSR hooks |
| [L553](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L553) | `ssr: directives › custom directive w/ getSSRProps (optimized)` | Unsupported | Custom directive SSR hooks |
| [L585](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L585) | `ssr: directives › custom directive w/ getSSRProps (expose)` | Unsupported | Custom directive SSR hooks |
| [L624](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L624) | `ssr: directives › template checkbox with true-value on the root` | Passing | `CheckboxRootScalar` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (root) › truthy mismatch` | Passing | `CheckboxRootMismatch` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (root) › false` | Passing | `CheckboxRootFalse` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (root) › zero` | Passing | `CheckboxRootZero` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (root) › empty string` | Passing | `CheckboxRootEmpty` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (root) › null` | Unsupported | Nullable scalar models |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (root) › explicit undefined` | Passing | `CheckboxRootUndefined` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (root) › loose scalar match` | Passing | `CheckboxRootLoose` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (root) › array membership` | Passing | `CheckboxRootArray` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (root) › array before true-value` | Unsupported | Array-valued true-value bindings |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (root) › set membership` | Unsupported | Set models and iteration |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (root) › strict set membership` | Unsupported | Set models and iteration |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (nested) › truthy mismatch` | Passing | `CheckboxNestedMismatch` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (nested) › false` | Passing | `CheckboxNestedFalse` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (nested) › zero` | Passing | `CheckboxNestedZero` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (nested) › empty string` | Passing | `CheckboxNestedEmpty` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (nested) › null` | Unsupported | Nullable scalar models |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (nested) › explicit undefined` | Passing | `CheckboxNestedUndefined` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (nested) › loose scalar match` | Passing | `CheckboxNestedLoose` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (nested) › array membership` | Passing | `CheckboxNestedArray` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (nested) › array before true-value` | Unsupported | Array-valued true-value bindings |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (nested) › set membership` | Unsupported | Set models and iteration |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (nested) › strict set membership` | Unsupported | Set models and iteration |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (dynamic type) › truthy mismatch` | Passing | `CheckboxDynamicMismatch` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (dynamic type) › false` | Passing | `CheckboxDynamicFalse` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (dynamic type) › zero` | Passing | `CheckboxDynamicZero` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (dynamic type) › empty string` | Passing | `CheckboxDynamicEmpty` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (dynamic type) › null` | Unsupported | Nullable scalar models |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (dynamic type) › explicit undefined` | Passing | `CheckboxDynamicUndefined` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (dynamic type) › loose scalar match` | Passing | `CheckboxDynamicLoose` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (dynamic type) › array membership` | Passing | `CheckboxDynamicArray` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (dynamic type) › array before true-value` | Unsupported | Array-valued true-value bindings |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (dynamic type) › set membership` | Unsupported | Set models and iteration |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (dynamic type) › strict set membership` | Unsupported | Set models and iteration |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (v-bind) › truthy mismatch` | Passing | `CheckboxSpreadMismatch` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (v-bind) › false` | Passing | `CheckboxSpreadFalse` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (v-bind) › zero` | Passing | `CheckboxSpreadZero` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (v-bind) › empty string` | Passing | `CheckboxSpreadEmpty` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (v-bind) › null` | Unsupported | Nullable scalar models |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (v-bind) › explicit undefined` | Passing | `CheckboxSpreadUndefined` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (v-bind) › loose scalar match` | Passing | `CheckboxSpreadLoose` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (v-bind) › array membership` | Passing | `CheckboxSpreadArray` |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (v-bind) › array before true-value` | Unsupported | Array-valued true-value bindings |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (v-bind) › set membership` | Unsupported | Set models and iteration |
| [L650](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L650) | `ssr: directives › template checkbox with true-value (v-bind) › strict set membership` | Unsupported | Set models and iteration |
| [L679](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L679) | `ssr: directives › template checkbox with a Set: <input type="checkbox" value="foo" v-model="model">` | Unsupported | Set models and iteration |
| [L679](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L679) | `ssr: directives › template checkbox with a Set: <div><input type="checkbox" value="foo" v-model="model"></div>` | Unsupported | Set models and iteration |
| [L679](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L679) | `ssr: directives › template checkbox with a Set: <div><input :type="type" value="foo" v-model="model"></div>` | Unsupported | Set models and iteration |
| [L679](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L679) | `ssr: directives › template checkbox with a Set: <div><input v-bind="props" v-model="model"></div>` | Unsupported | Set models and iteration |
| [L700](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L700) | `ssr: directives › template checkbox uses the final merged true-value` | Passing | `CheckboxOverride` |
| [L714](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L714) | `ssr: directives › template checkbox with a Set and no value: <input type="checkbox" v-model="model">` | Unsupported | Set models and iteration |
| [L714](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L714) | `ssr: directives › template checkbox with a Set and no value: <div><input type="checkbox" v-model="model"></div>` | Unsupported | Set models and iteration |
| [L714](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L714) | `ssr: directives › template checkbox with a Set and no value: <div><input :type="type" v-model="model"></div>` | Unsupported | Set models and iteration |
| [L714](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDirectives.spec.ts#L714) | `ssr: directives › template checkbox with a Set and no value: <div><input v-bind="props" v-model="model"></div>` | Unsupported | Set models and iteration |

## server-renderer/ssrDynamicComponent.spec.ts

<!-- spec ade0e37f69b4078277bb944e5a12a194d61237f58fcbda84084d4120f054dff6 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L5](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDynamicComponent.spec.ts#L5) | `ssr: dynamic component › resolved to component` | Passing | `DynamicImported` |
| [L20](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDynamicComponent.spec.ts#L20) | `ssr: dynamic component › resolved to component with v-show` | Passing | `DynamicShow` |
| [L37](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDynamicComponent.spec.ts#L37) | `ssr: dynamic component › resolve to element` | Passing | `DynamicTag` |
| [L47](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDynamicComponent.spec.ts#L47) | `ssr: dynamic component › resolve to component vnode` | Unsupported | A prebuilt VNode as the component selector |
| [L66](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrDynamicComponent.spec.ts#L66) | `ssr: dynamic component › resolve to element vnode` | Unsupported | A prebuilt VNode as the component selector |

## server-renderer/ssrInterpolate.spec.ts

<!-- spec db2eff7c98e5192c5725d91cb21e78824a6d4dee2da38c0402615ec217ea9ac7 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L4](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrInterpolate.spec.ts#L4) | `ssr: interpolate` | Unsupported | Object and array display |

## server-renderer/ssrRender.spec.ts

<!-- spec d830a8be12e63e2b743c043c1eecd2c87b75148f5b24a13bee8208d088cac69d -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L25](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRender.spec.ts#L25) | `ssr: render error leak › should GC apps created after a render error in a forwarded slot` | Excluded | JavaScript garbage collection and lifecycle |
| [L55](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRender.spec.ts#L55) | `ssr: render error leak › should GC apps created after a render error in an inline block (`v-if`)` | Excluded | JavaScript garbage collection and lifecycle |

## server-renderer/ssrRenderAttrs.spec.ts

<!-- spec ddcc114147ba37418f2fc8245866b4087dea491effd597f7702ff059b7565e87 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L10](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L10) | `ssr: renderAttrs › ignore reserved props` | Passing | `ElementOmitted` |
| [L22](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L22) | `ssr: renderAttrs › normal attrs` | Passing | `RenderAttrsNormal` |
| [L31](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L31) | `ssr: renderAttrs › bigint attrs` | Excluded | BigInt is outside the shared number model |
| [L43](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L43) | `ssr: renderAttrs › empty value attrs` | Passing | `RenderAttrsEmpty` |
| [L51](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L51) | `ssr: renderAttrs › escape attrs` | Passing | `RenderAttrsEscaped` |
| [L59](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L59) | `ssr: renderAttrs › boolean attrs` | Unsupported | Boolean attribute coercion from numbers |
| [L70](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L70) | `ssr: renderAttrs › playsinline boolean attr` | Passing | `VideoInline` |
| [L75](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L75) | `ssr: renderAttrs › media boolean attrs` | Passing | `MediaBoolean` |
| [L90](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L90) | `ssr: renderAttrs › webkitdirectory boolean attr` | Passing | `FileDirectory` |
| [L96](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L96) | `ssr: renderAttrs › hidden enumerated attribute` | Passing | `HiddenMerged` |
| [L109](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L109) | `ssr: renderAttrs › ignore falsy values` | Passing | `RenderAttrsFalsy` |
| [L119](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L119) | `ssr: renderAttrs › ignore non-renderable values` | Unsupported | Arbitrary objects and functions in attributes |
| [L129](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L129) | `ssr: renderAttrs › props to attrs` | Passing | `RenderAttrsNames` |
| [L138](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L138) | `ssr: renderAttrs › preserve name on custom element` | Unsupported | Custom element casing |
| [L149](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L149) | `ssr: renderAttrs › preserve name on svg elements` | Passing | `SvgAttributeNames` |
| [L160](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L160) | `ssr: renderAttrs › ignore attr names containing carriage returns` | Excluded | Unsafe dynamic attribute names are forbidden |
| [L171](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L171) | `ssr: renderAttrs › attribute named hasOwnProperty` | Unsupported | Object prototype names in HTML bindings |
| [L171](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L171) | `ssr: renderAttrs › attribute named toString` | Unsupported | Object prototype names in HTML bindings |
| [L171](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L171) | `ssr: renderAttrs › attribute named valueOf` | Unsupported | Object prototype names in HTML bindings |
| [L171](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L171) | `ssr: renderAttrs › attribute named constructor` | Unsupported | Object prototype names in HTML bindings |
| [L171](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L171) | `ssr: renderAttrs › attribute named __proto__` | Unsupported | Object prototype names in HTML bindings |
| [L186](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L186) | `ssr: renderAttr › basic` | Passing | `RenderAttrsDirect` |
| [L190](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L190) | `ssr: renderAttr › null and undefined` | Passing | `RenderAttrsNullable` |
| [L195](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L195) | `ssr: renderAttr › bigint` | Excluded | BigInt is outside the shared number model |
| [L199](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L199) | `ssr: renderAttr › escape` | Passing | `RenderAttrsDirectEscape` |
| [L207](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L207) | `ssr: renderClass › via renderProps` | Passing | `RenderAttrsClassArray` |
| [L215](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L215) | `ssr: renderClass › standalone` | Passing | `RenderAttrsClassValues` |
| [L222](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L222) | `ssr: renderClass › escape class values` | Passing | `RenderAttrsClassString` |
| [L226](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L226) | `ssr: renderClass › className` | Excluded | Use class or :class in shared templates |
| [L241](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L241) | `ssr: renderStyle › via renderProps` | Passing | `RenderAttrsStyleObject` |
| [L253](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L253) | `ssr: renderStyle › standalone` | Passing | `RenderAttrsStyleValues` |
| [L268](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L268) | `ssr: renderStyle › number handling` | Passing | `RenderAttrsStyleNumbers` |
| [L277](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L277) | `ssr: renderStyle › vendor prefix handling` | Passing | `StyleVendorPrefixes` |
| [L289](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L289) | `ssr: renderStyle › escape inline CSS` | Passing | `RenderAttrsStyleEscape` |
| [L298](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts#L298) | `ssr: renderStyle › useCssVars handling` | Excluded | SFC CSS v-bind() is forbidden. Use CSS custom properties with :style |

## server-renderer/ssrRenderList.spec.ts

<!-- spec 23939d7f643975bb05f9b88267a4c51030379e2373583860bda74e6cdd774bf3 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L10](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderList.spec.ts#L10) | `ssr: renderList › should render items in an array` | Passing | `VForIndex` |
| [L17](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderList.spec.ts#L17) | `ssr: renderList › should render characters of a string` | Unsupported | String iteration |
| [L22](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderList.spec.ts#L22) | `ssr: renderList › should render integers 1 through N when given a number N` | Passing | `VForRange` |
| [L27](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderList.spec.ts#L27) | `ssr: renderList › should warn when given a non-integer N` | Unsupported | Range validation |
| [L34](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderList.spec.ts#L34) | `ssr: renderList › should warn when given a negative N` | Unsupported | Numeric range validation and diagnostics |
| [L41](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderList.spec.ts#L41) | `ssr: renderList › should not warn when given 0` | Unsupported | Vue runtime warning assertions for numeric ranges |
| [L48](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderList.spec.ts#L48) | `ssr: renderList › should render properties in an object` | Passing | `VForObject` |
| [L55](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderList.spec.ts#L55) | `ssr: renderList › should render an item for entry in an iterable` | Unsupported | Iterable protocol |
| [L68](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderList.spec.ts#L68) | `ssr: renderList › should render items in a Set` | Unsupported | Set models and iteration |
| [L75](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderList.spec.ts#L75) | `ssr: renderList › should render items in a Map` | Unsupported | Map and iterable protocol |
| [L86](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderList.spec.ts#L86) | `ssr: renderList › should iterate iterables lazily without intermediate allocation` | Unsupported | Map and iterable protocol |
| [L107](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderList.spec.ts#L107) | `ssr: renderList › should not render items when source is 0` | Passing | `EmptyRange` |
| [L112](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderList.spec.ts#L112) | `ssr: renderList › should not render items when source is undefined` | Passing | `VForOptional` |
| [L119](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrRenderList.spec.ts#L119) | `ssr: renderList › should render nothing for an invalid range in prod` | Unsupported | Numeric range validation and diagnostics |

## server-renderer/ssrScopeId.spec.ts

<!-- spec 5cb7a67815188267b27edfec9988ccc69143e12ef821eddf357ff6ecbce8c4d2 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L11](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrScopeId.spec.ts#L11) | `ssr: scopedId runtime behavior › id on component root` | Passing | `ScopeRoot` |
| [L29](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrScopeId.spec.ts#L29) | `ssr: scopedId runtime behavior › id and :slotted on component root` | Passing | `ScopeChild` |
| [L80](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrScopeId.spec.ts#L80) | `ssr: scopedId runtime behavior › :slotted on forwarded slots` | Passing | `ScopeForwarded` |
| [L164](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrScopeId.spec.ts#L164) | `ssr: scopedId runtime behavior › scopeId inheritance across ssr-compiled and on-ssr compiled parent chain` | Unsupported | Mixed template and render function chain |
| [L189](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrScopeId.spec.ts#L189) | `ssr: scopedId runtime behavior › :slotted on forwarded slots on component` | Passing | `ScopeForwardChild` |
| [L279](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrScopeId.spec.ts#L279) | `ssr: scopedId runtime behavior › avoid duplicate scopeId through recursive ssr vnode roots` | Unsupported | Recursive component scopes |
| [L297](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrScopeId.spec.ts#L297) | `ssr: scopedId runtime behavior › avoid duplicate scopeId through recursive render roots` | Unsupported | Recursive component scopes |

## server-renderer/ssrSlot.spec.ts

<!-- spec 6f70484637f0c0c02f86eb2cec1d2308e86fae9b2ef03275bb4f4600a03e7bf3 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L11](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrSlot.spec.ts#L11) | `ssr: slot › text slot` | Passing | `SlotsText` |
| [L22](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrSlot.spec.ts#L22) | `ssr: slot › element slot` | Passing | `SlotsElement` |
| [L33](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrSlot.spec.ts#L33) | `ssr: slot › empty slot` | Passing | `SlotsPlaceholder` |
| [L48](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrSlot.spec.ts#L48) | `ssr: slot › empty slot (manual comments)` | Passing | `SlotsComment` |
| [L63](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrSlot.spec.ts#L63) | `ssr: slot › empty slot (multi-line comments)` | Passing | `SlotsMultiline` |
| [L78](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrSlot.spec.ts#L78) | `ssr: slot › multiple elements` | Passing | `SlotsSiblings` |
| [L89](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrSlot.spec.ts#L89) | `ssr: slot › fragment slot (template v-if)` | Passing | `SlotsFragmentText` |
| [L100](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrSlot.spec.ts#L100) | `ssr: slot › fragment slot (template v-if + multiple elements)` | Passing | `SlotsFragmentPair` |
| [L113](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrSlot.spec.ts#L113) | `ssr: slot › nullish slot props` | Unsupported | Nullish slot bindings |
| [L140](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrSlot.spec.ts#L140) | `ssr: slot › transition slot` | Passing | `SlotTransition` |
| [L249](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrSlot.spec.ts#L249) | `ssr: slot › transition-group slot` | Passing | `SlotTransitionGroup` |
| [L265](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrSlot.spec.ts#L265) | `ssr: slot › async component slot with v-if true` | Unsupported | Lazy component wrapper forwarding a conditional slot through a render function |
| [L297](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrSlot.spec.ts#L297) | `ssr: slot › dynamic component slot` | Passing | `DynamicSlot` |

## server-renderer/ssrSuspense.spec.ts

<!-- spec c9179c115a05d78cfc9cd5145f715d6c193c51d3bc7bad86391cb2ebcc301cf6 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L19](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrSuspense.spec.ts#L19) | `SSR Suspense › content` | Passing | `AsyncSuspense` |
| [L32](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrSuspense.spec.ts#L32) | `SSR Suspense › reject` | Passing | `SuspenseReject` |
| [L48](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrSuspense.spec.ts#L48) | `SSR Suspense › 2 components` | Passing | `AsyncPair` |
| [L63](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrSuspense.spec.ts#L63) | `SSR Suspense › resolving component + rejecting component` | Passing | `SuspensePartial` |
| [L81](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrSuspense.spec.ts#L81) | `SSR Suspense › failing suspense in passing suspense` | Passing | `SuspenseRejectInside` |
| [L106](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrSuspense.spec.ts#L106) | `SSR Suspense › propagates sync errors from compiled ssrRenderSuspense default slot` | Unsupported | Nested suspense and error propagation |
| [L131](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrSuspense.spec.ts#L131) | `SSR Suspense › passing suspense in failing suspense` | Passing | `SuspenseRejectOutside` |

## server-renderer/ssrTeleport.spec.ts

<!-- spec 6a73d1cbeaaf9d3912528318b0a6d3d276d8190cc1339bfe0d9b317253999850 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L11](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrTeleport.spec.ts#L11) | `ssrRenderTeleport › teleport rendering (compiled)` | Passing | `TeleportContent` |
| [L38](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrTeleport.spec.ts#L38) | `ssrRenderTeleport › teleport rendering (compiled + disabled)` | Passing | `TeleportInline` |
| [L67](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrTeleport.spec.ts#L67) | `ssrRenderTeleport › teleport rendering (vnode)` | Unsupported | Teleport passed as a raw VNode |
| [L85](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrTeleport.spec.ts#L85) | `ssrRenderTeleport › teleport rendering (vnode + disabled)` | Unsupported | Teleport passed as a raw VNode |
| [L106](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrTeleport.spec.ts#L106) | `ssrRenderTeleport › multiple teleports with same target` | Passing | `TeleportMultiple` |
| [L130](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrTeleport.spec.ts#L130) | `ssrRenderTeleport › teleport inside async component` | Passing | `AsyncPortal` |
| [L149](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrTeleport.spec.ts#L149) | `ssrRenderTeleport › teleport inside async component (stream)` | Unsupported | Streamed async Teleport buffers |
| [L184](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrTeleport.spec.ts#L184) | `ssrRenderTeleport › teleport resolves nested async content inside suspense` | Unsupported | Lazy async component wrappers inside teleported Suspense |
| [L213](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrTeleport.spec.ts#L213) | `ssrRenderTeleport › css vars of the owner reach the teleported content (compiled)` | Excluded | SFC CSS v-bind() is forbidden. Use CSS custom properties with :style |

## server-renderer/ssrVModelHelpers.spec.ts

<!-- spec d0eaebad43390f59779f13d5495f39e6602633699a9cca5811d72468edc40935 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L8](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrVModelHelpers.spec.ts#L8) | `ssr: v-model helpers › ssrRenderDynamicModel` | Passing | `ModelDirect` |
| [L24](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrVModelHelpers.spec.ts#L24) | `ssr: v-model helpers › ssrGetDynamicModelProps` | Passing | `ModelMerged` |
| [L116](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrVModelHelpers.spec.ts#L116) | `ssr: v-model helpers › checkbox distinguishes an omitted true-value from undefined` | Passing | `CheckboxPresence` |

## server-renderer/ssrWatch.spec.ts

<!-- spec 834518e047f502caed9064b58a4bebcc3d458e63ad20e34f0607d58263c4a7b5 -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L24](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrWatch.spec.ts#L24) | `ssr: watch › should work w/ flush:sync` | Excluded | Reactive watchers during server rendering |
| [L49](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrWatch.spec.ts#L49) | `ssr: watch › should work with flush: sync and immediate: true` | Excluded | Reactive watchers during server rendering |
| [L79](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrWatch.spec.ts#L79) | `ssr: watch › should run once with immediate: true` | Excluded | Reactive watchers during server rendering |
| [L106](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrWatch.spec.ts#L106) | `ssr: watch › should run once with immediate: true and flush: post` | Excluded | Reactive watchers during server rendering |
| [L134](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrWatch.spec.ts#L134) | `ssr: watch › options-api watchers should not be created for async setup components` | Excluded | Reactive watchers during server rendering |
| [L162](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrWatch.spec.ts#L162) | `ssr: watch › should not run non-immediate watchers registered after async context restore` | Excluded | Reactive watchers during server rendering |
| [L201](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrWatch.spec.ts#L201) | `ssr: watch › should not run non-immediate watchers registered after async context restore on rejection` | Excluded | Reactive watchers during server rendering |
| [L247](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrWatch.spec.ts#L247) | `ssr: watchEffect › should run with flush: sync` | Excluded | Reactive watchers during server rendering |
| [L276](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrWatch.spec.ts#L276) | `ssr: watchEffect › should run once with default flush (pre)` | Excluded | Reactive watchers during server rendering |
| [L299](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrWatch.spec.ts#L299) | `ssr: watchEffect › should not run for flush: post` | Excluded | Reactive watchers during server rendering |
| [L327](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrWatch.spec.ts#L327) | `ssr: watch gc › should not retain apps when a watcher stop handle is registered with onScopeDispose after async context restore` | Excluded | JavaScript garbage collection and lifecycle |
| [L385](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/ssrWatch.spec.ts#L385) | `ssr: watch gc › options-api should not retain apps with async setup + watcher on global state` | Excluded | JavaScript garbage collection and lifecycle |

## server-renderer/webStream.spec.ts

<!-- spec 6a19aa80c8836a4ed8a4019836170c51ac6910139e67a8d1a50d7e31daab6aae -->

| Vue | Suite and case | Status | Local test or reason |
| --- | --- | --- | --- |
| [L15](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/webStream.spec.ts#L15) | `renderToWebStream` | Excluded | JavaScript Web Streams API |
| [L41](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/webStream.spec.ts#L41) | `pipeToWebWritable` | Excluded | JavaScript Web Streams API |
