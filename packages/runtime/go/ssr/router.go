package ssr

import router "github.com/madeofsun/go-ssr/go-forks/vue-router"

// RouterLink renders the default anchor and invokes its slot directly,
// matching Vue Router's render function (no slot fragment markers).
func (b *Buffer) RouterLink(name string, params router.Params, slots Slots, scope Scope) {
	href, active, exact := b.Route.Link(name, params)
	b.WriteString("<a")
	if exact {
		b.WriteString(` aria-current="page"`)
	}

	b.WriteString(` href="`)
	b.Text(href)
	b.WriteString(`" class="`)
	if active {
		b.WriteString("router-link-active")
	}
	if exact {
		b.WriteString(" router-link-exact-active")
	}

	b.WriteByte('"')
	b.RootAttrs(nil, scope)
	b.WriteByte('>')
	if content := slots.Get("default"); content != nil {
		content(b, "")
	}

	b.WriteString("</a>")
}
