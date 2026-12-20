// Package native is the handwritten Go equivalent of the playground components.
package native

import "vue-go-ssr/go/ssr"

type ReadingList struct {
	Books []Book `json:"books"`
}

type Book struct {
	ID     string                `json:"id"`
	Title  string                `json:"title"`
	Author ssr.Optional[*string] `json:"author"`
	Read   bool                  `json:"read"`
}

// Render mirrors App.vue at initial mount. The unread filter always starts off.
func Render(state ReadingList) string {
	var out ssr.Buffer
	out.Grow(192 + 128*len(state.Books))
	out.WriteString(`<main><header><h1>Reading list</h1><button type="button" aria-pressed="false"`)
	out.BoolAttr("disabled", len(state.Books) == 0)
	out.WriteString(`>Unread only</button></header><ul>` + ssr.FragmentStart)
	for i := range state.Books {
		renderBookRow(&out, &state.Books[i])
	}
	out.WriteString(ssr.FragmentEnd + "</ul>")
	if len(state.Books) == 0 {
		out.WriteString("<p>No books to show.</p>")
	} else {
		out.WriteString(ssr.EmptyComment)
	}
	out.WriteString("</main>")
	return out.String()
}

func renderBookRow(out *ssr.Buffer, book *Book) {
	out.WriteString("<li")
	out.Attr("data-id", book.ID)
	out.WriteString("><div><strong>")
	out.Text(book.Title)
	out.WriteString("</strong>")
	switch {
	case !book.Author.Present:
		out.WriteString("<small>Anonymous</small>")
	case book.Author.Value == nil:
		out.WriteString(ssr.EmptyComment)
	default:
		out.WriteString("<small>")
		out.Text(*book.Author.Value)
		out.WriteString("</small>")
	}
	out.WriteString("</div>")
	if book.Read {
		out.WriteString("<span>Read</span>")
	} else {
		out.WriteString(ssr.EmptyComment)
	}
	out.WriteString("</li>")
}
