package ssr

import (
	"math"
	"strconv"
)

// FormModel keeps the scalar's truth value separate from the text used by
// Vue's loose comparisons. For example, 0 matches "0" but is falsy.
type FormModel struct {
	text    string
	truthy  bool
	choices []string
}

type formScalar interface{ string | bool | int | float64 }

func Scalar[T formScalar](value T) FormModel {
	switch v := any(value).(type) {
	case string:
		return FormModel{text: v, truthy: v != ""}
	case bool:
		return FormModel{text: strconv.FormatBool(v), truthy: v}
	case int:
		return FormModel{text: strconv.Itoa(v), truthy: v != 0}
	case float64:
		return FormModel{text: NumberString(v), truthy: v != 0 && !math.IsNaN(v)}
	}

	panic("unsupported form scalar")
}

func Choices[T formScalar](values []T) FormModel {
	items := make([]string, len(values))
	for i, v := range values {
		items[i] = Scalar(v).text
	}
	return FormModel{choices: items}
}

// Contains compares directly against the typed selection. Avoid building a
// converted copy of the entire model for each option in a v-for loop.
func Contains[T formScalar](values []T, choice string) bool {
	for _, v := range values {
		if Scalar(v).text == choice {
			return true
		}
	}
	return false
}

// IncludeChecked mirrors ssrIncludeBooleanAttr for a static checkbox.
// Empty strings count as present here. Dynamic input types use truthiness.
func (m FormModel) IncludeChecked() bool {
	return m.truthy || m.text == ""
}

func (m FormModel) Matches(value string) bool {
	if m.choices == nil {
		return m.text == value
	}

	for _, item := range m.choices {
		if item == value {
			return true
		}
	}
	return false
}

func (m FormModel) Checked(value string, trueValue ...string) bool {
	if m.choices != nil {
		return m.Matches(value)
	}
	if len(trueValue) > 0 {
		return m.Matches(trueValue[0])
	}
	return m.truthy
}

// DynamicModel writes a direct binding. Empty text values keep their quotes.
func (b *Buffer) DynamicModel(kind string, model FormModel, value string, trueValue ...string) {
	switch kind {
	case "radio":
		b.BoolAttr("checked", model.Matches(value))
	case "checkbox":
		b.BoolAttr("checked", model.Checked(value, trueValue...))
	default:
		if model.choices == nil {
			b.Attr("value", model.text)
		}
	}
}

// ModelAttrs applies Vue's dynamic model props after merging inherited attrs.
// An unchecked checkbox overrides an inherited checked, unlike a radio.
func ModelAttrs(attrs Attrs, model FormModel) Attrs {
	kind, value := "", "undefined"
	var trueValue []string

	for _, a := range attrs {
		if a.Name == "true-value" {
			text := a.Value
			if a.Omit {
				text = "undefined"
			}
			trueValue = []string{text}
		}

		if a.Omit {
			continue
		}

		switch a.Name {
		case "type":
			kind = a.Value
		case "value":
			value = a.Value
		}
	}

	switch kind {
	case "radio":
		if !model.Matches(value) {
			return attrs
		}
	case "checkbox":
		return MergeAttrs(attrs, Attrs{{Name: "checked", Omit: !model.Checked(value, trueValue...)}})
	default:
		return MergeAttrs(attrs, Attrs{{Name: "value", Value: model.text, Omit: model.choices != nil}})
	}

	return MergeAttrs(attrs, Attrs{{Name: "checked"}})
}
