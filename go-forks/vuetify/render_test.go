package vuetify

import (
	"strings"
	"testing"

	"github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
)

func TestEscapedButton(t *testing.T) {
	var out ssr.Buffer
	attrs := ssr.Attrs{{Name: "class", Value: `x" onclick="bad`}, {Name: "aria-label", Value: "<&"}}
	VBtn(&out, VBtnProps{Variant: "text"}, attrs, ssr.Slots{{Name: "default", Render: func(out *ssr.Buffer, _ string) { out.Text("<label>") }}})
	for _, part := range []string{`x&quot; onclick=&quot;bad`, `aria-label="&lt;&amp;"`, `&lt;label&gt;`} {
		if !strings.Contains(out.String(), part) {
			t.Fatalf("missing escaped value %s in %s", part, out.String())
		}
	}
}
