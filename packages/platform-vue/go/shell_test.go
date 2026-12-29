package platform

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
)

const template = `<!--app-state--><main><!--app-html--></main>`

func TestShellMarkers(t *testing.T) {
	for _, raw := range []string{
		"<!--app-html-->",
		"<!--app-state-->",
		"<!--app-html--><!--app-state-->",
		template + template,
		template + "<!--teleport:-->",
		template + "<!--teleport:#x--><!--teleport:#x-->",
	} {
		if _, err := parseShell(raw); err == nil {
			t.Errorf("accepted invalid shell %q", raw)
		}
	}
}

func TestPageStateAndTeleports(t *testing.T) {
	shell, err := parseShell(template + `<aside><!--teleport:#a--></aside><footer><!--teleport:#b--></footer>`)
	if err != nil {
		t.Fatal(err)
	}

	state, err := PublicState("</script><script>unsafe()")
	if err != nil {
		t.Fatal(err)
	}

	w := httptest.NewRecorder()
	page := Page{shell: shell, w: w, r: httptest.NewRequest("GET", "/", nil), Status: http.StatusNotFound, State: state}
	page.Render(func(out *ssr.Buffer) {
		out.WriteString("<!--app-state-->")
		out.Teleport("#b", false, func() { out.WriteString("second") })
		out.Teleport("#a", false, func() { out.WriteString("first") })
	})

	body := w.Body.String()
	if w.Code != 404 || strings.Contains(body, "<script>unsafe") || !strings.Contains(body, `\u003c/script\u003e`) {
		t.Fatalf("unexpected public state: %d %s", w.Code, body)
	}

	for _, part := range []string{`id="pinia-state">{}</script>`, "<main><!--app-state-->", "<aside><!--teleport start anchor-->first", "<footer><!--teleport start anchor-->second"} {
		if !strings.Contains(body, part) {
			t.Errorf("missing %q in %s", part, body)
		}
	}
}

func TestMissingTeleportDoesNotPublishPage(t *testing.T) {
	shell, err := parseShell(template)
	if err != nil {
		t.Fatal(err)
	}

	w := httptest.NewRecorder()
	page := Page{shell: shell, w: w, r: httptest.NewRequest("GET", "/", nil), Status: http.StatusOK}
	page.Render(func(out *ssr.Buffer) {
		out.WriteString("partial")
		out.Teleport("#unknown", false, func() {})
	})
	if w.Code != 500 || strings.Contains(w.Body.String(), "partial") || strings.Contains(w.Body.String(), "<script") {
		t.Fatalf("unexpected response: %d %s", w.Code, w.Body.String())
	}
}

func TestDocumentAttributesOverrideShellDefaultsOnce(t *testing.T) {
	shell := shell{head: `<html LANG="en" data-other="a > b"><head></head><body class='base' hidden>`}
	var page Page
	page.Out.UseHead(ssr.Head{HTMLAttrs: map[string]string{"lang": "fr"}, BodyAttrs: map[string]string{"class": "page base"}})
	got := shell.withHead(&page)
	want := `<html data-other="a > b" lang="fr"><head></head><body hidden class="base page">`
	if got != want {
		t.Fatalf("got %s, want %s", got, want)
	}
}
