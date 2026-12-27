package panels

import "github.com/madeofsun/go-ssr/packages/runtime/go/ssr"

type CardProps struct {
	Title string
	Quiet *bool
}

func Card(out *ssr.Buffer, props CardProps, attrs ssr.Attrs, slots ssr.Slots) {
	out.WriteString("<article")
	out.Attrs(attrs)
	out.WriteString(">")

	if props.Quiet == nil || !*props.Quiet {
		out.WriteString("<h2>")
		out.Text(props.Title)
		out.WriteString("</h2>")
	}

	out.Slot(slots.Get("default"), "", nil)
	if slots.Has("footer") {
		out.Slot(slots.Get("footer"), "", nil)
	}
	out.WriteString("</article>")
}
