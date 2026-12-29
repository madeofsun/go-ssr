package platform

import (
	"encoding/json"
	"errors"
	"net/http"

	"github.com/madeofsun/go-ssr/packages/runtime/go/apperror"
	"github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
)

// ErrorRenderer receives a fresh buffer without the failed page's application state.
type ErrorRenderer func(*ssr.Buffer, apperror.Error)

func publicError(cause error) apperror.Error {
	if errors.Is(cause, ErrBlocked) {
		return apperror.New(http.StatusNotFound, "Not Found")
	}
	return apperror.Public(cause)
}

func (p *Page) navigationError(w http.ResponseWriter, cause error) {
	public := publicError(cause)
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(public.Status)
	if p.r.Method != http.MethodHead {
		json.NewEncoder(w).Encode(map[string]apperror.Error{"error": public})
	}
}

func (p *Page) renderError(cause error) {
	public := publicError(cause)

	script, err := jsonScript("app-error", public)
	if err != nil {
		http.Error(p.w, "Internal Server Error", http.StatusInternalServerError)
		return
	}

	fallback := &Page{w: p.w, r: p.r, shell: p.shell, Status: public.Status, State: State{script: script}}
	fallback.Out.SetRequest(ssr.WithAssetURLs(p.r.Context(), p.shell.assetURLs), nil)
	fallback.Render(func(out *ssr.Buffer) {
		p.errorPage(out, public)
	})
}
