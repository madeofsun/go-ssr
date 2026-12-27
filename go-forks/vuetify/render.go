// Package vuetify ports a closed subset of Vuetify 4.4.1's VNode renderers.
// See LICENSE.md and packages/vuetify/src/components in vuetifyjs/vuetify.
// Keep false children, nested fragments and empty styles: Vue hydrates them.
package vuetify

import "github.com/madeofsun/go-ssr/packages/runtime/go/ssr"

// The compiler checks variants, attributes and slot names. Dynamic values
// still cross the same escaping boundary as ordinary Vue templates.
func classes(out *ssr.Buffer, name, variant string, attrs ssr.Attrs) {
	out.WriteString(` class="`)
	out.WriteString(name)
	if name == "v-table" {
		out.WriteString(" v-table--gridlines-horizontal")
	}

	out.WriteString(" v-theme--light ")
	out.WriteString(name)
	out.WriteString("--density-default")
	if name != "v-card" && name != "v-table" {
		out.WriteString(" ")
		out.WriteString(name)
		out.WriteString("--size-default")
	}

	if variant != "" {
		out.WriteString(" ")
		out.WriteString(name)
		out.WriteString("--variant-")
		out.Text(variant)
	}

	for _, a := range attrs {
		if a.Name == "class" && a.Value != "" {
			out.WriteString(" ")
			out.Text(a.Value)
		}
	}

	out.WriteString(`" style=""`)
}

// Vuetify's VDefaultsProvider adds a fragment around the slot's own array.
func defaults(out *ssr.Buffer, slots ssr.Slots) {
	out.WriteString(ssr.FragmentStart)
	out.Slot(slots.Get("default"), "", nil)
	out.WriteString(ssr.FragmentEnd)
}

type VBtnProps struct {
	Variant string
}

func VBtn(out *ssr.Buffer, props VBtnProps, attrs ssr.Attrs, slots ssr.Slots) {
	out.WriteString(`<button type="button"`)
	classes(out, "v-btn", props.Variant, attrs)
	for _, a := range attrs {
		if a.Name == "aria-label" && !a.Omit {
			out.MergedAttr(a.Name, a.Value)
		}
	}

	out.WriteString(`><!--[--><span class="v-btn__overlay"></span><span class="v-btn__underlay"></span><!--]--><!----><span class="v-btn__content" data-no-activator>`)
	defaults(out, slots)
	out.WriteString(`</span><!----><!----></button>`)
}

func VAvatar(out *ssr.Buffer, _ struct{}, attrs ssr.Attrs, slots ssr.Slots) {
	out.WriteString("<div")
	classes(out, "v-avatar", "flat", attrs)
	out.WriteString(">")
	defaults(out, slots)
	out.WriteString(`<!--[--><!----><span class="v-avatar__underlay"></span><!--]--></div>`)
}

type VChipProps struct {
	Variant string
}

func VChip(out *ssr.Buffer, props VChipProps, attrs ssr.Attrs, slots ssr.Slots) {
	out.WriteString("<span")
	classes(out, "v-chip", props.Variant, attrs)
	out.WriteString(` draggable="false"><!--[--><!----><span class="v-chip__underlay"></span><!--]--><!----><!----><div class="v-chip__content" data-no-activator>`)
	out.Slot(slots.Get("default"), "", nil)
	out.WriteString(`</div><!----><!----></span>`)
}

func VTable(out *ssr.Buffer, _ struct{}, attrs ssr.Attrs, slots ssr.Slots) {
	out.WriteString("<div")
	classes(out, "v-table", "", attrs)
	out.WriteString(`><!----><div class="v-table__wrapper" style=""><table><!---->`)
	out.Slot(slots.Get("default"), "", nil)
	out.WriteString(`</table></div><!----></div>`)
}

// VCard always mounts LoaderSlot, including its inactive VProgressLinear.
const inactiveLoader = `<div class="v-card__loader"><div class="v-progress-linear v-theme--light v-locale--is-ltr" ` +
	`style="top:0;height:0;--v-progress-linear-height:2px;--v-progress-reveal-duration:900ms;--v-progress-chunk-gap:4px;" ` +
	`role="progressbar" aria-hidden="true" aria-valuemin="0" aria-valuemax="100"><!--[--><!---->` +
	`<div class="v-progress-linear__background" style=""></div><div class="v-progress-linear__buffer" style="width:0%;"></div><!---->` +
	`<div class="v-progress-linear__indeterminate"><!----><!--[--><div class="v-progress-linear__indeterminate long" style=""></div>` +
	`<div class="v-progress-linear__indeterminate short" style=""></div><!--]--></div><!--]--><!----></div></div>`

type VCardProps struct {
	Variant string
}

func VCard(out *ssr.Buffer, props VCardProps, attrs ssr.Attrs, slots ssr.Slots) {
	out.WriteString("<div")
	classes(out, "v-card", props.Variant, attrs)
	out.WriteString("><!---->" + inactiveLoader + "<!----><!---->")
	out.Slot(slots.Get("default"), "", nil)
	out.WriteString(`<!----><!--[--><!----><span class="v-card__underlay"></span><!--]--></div>`)
}
