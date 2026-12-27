package platform

import (
	"errors"
	"net/http"

	"github.com/madeofsun/go-ssr/packages/runtime/go/apperror"
	"github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
)

// ErrorRenderer receives a fresh buffer without the failed page's application state.
type ErrorRenderer func(*ssr.Buffer, int, string)

func (p *Page) renderError(cause error) {
	public := apperror.Public(cause)
	if errors.Is(cause, ErrBlocked) {
		public = apperror.New(http.StatusNotFound, "Not Found")
	}

	script, err := jsonScript("app-error", public)
	if err != nil {
		http.Error(p.w, "Internal Server Error", http.StatusInternalServerError)
		return
	}

	fallback := &Page{w: p.w, r: p.r, shell: p.shell, Status: public.StatusCode, State: State{script: script}}
	fallback.Out.SetRequest(p.r.Context(), nil)
	fallback.Render(func(out *ssr.Buffer) {
		p.errorPage(out, public.StatusCode, public.StatusMessage)
	})
}
