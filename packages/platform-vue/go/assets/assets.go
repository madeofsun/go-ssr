// Package assets serves the indexed Vite files embedded in Go executables.
package assets

import (
	"encoding/json"
	"fmt"
	"io/fs"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// The build records a strong ETag for each representation that exists.
type asset struct {
	Immutable bool   `json:"immutable"`
	Identity  string `json:"identity"`
	Brotli    string `json:"br"`
	Gzip      string `json:"gzip"`
}

// New reads only the build index. Asset bytes stay in the embedded filesystem.
type Handler struct {
	http.Handler
	public []string
}

// Mount registers each public file exactly, leaving other application paths to the host.
func (h *Handler) Mount(mux *http.ServeMux) {
	if h == nil {
		return
	}
	mux.Handle("/__static/", h)
	for _, name := range h.public {
		mux.Handle((&url.URL{Path: name}).EscapedPath(), h)
	}
}

func New(client fs.FS) (*Handler, error) {
	raw, err := fs.ReadFile(client, "asset-index.json")
	if err != nil {
		return nil, fmt.Errorf("read embedded asset index: %w", err)
	}

	var index map[string]asset
	if err := json.Unmarshal(raw, &index); err != nil {
		return nil, fmt.Errorf("decode embedded asset index: %w", err)
	}

	files := http.FS(client)
	result := &Handler{}
	for name := range index {
		if !strings.HasPrefix(name, "/__static/") {
			if !strings.HasPrefix(name, "/") || !fs.ValidPath(name[1:]) || name == "/." || strings.HasPrefix(name, "/__data/") {
				return nil, fmt.Errorf("invalid public file %q", name)
			}
			result.public = append(result.public, name)
		}
	}
	result.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := r.URL.Path
		entry, ok := index[name]
		if !ok {
			http.NotFound(w, r)
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}

		w.Header().Add("Vary", "Accept-Encoding")
		encoding := entry.negotiate(r.Header.Values("Accept-Encoding"))
		filename, tag := name, entry.Identity

		switch encoding {
		case "br":
			filename, tag = name+".br", entry.Brotli
		case "gzip":
			filename, tag = name+".gz", entry.Gzip
		case "identity":
		default:
			http.Error(w, "no acceptable asset encoding", http.StatusNotAcceptable)
			return
		}

		file, err := files.Open(filename)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		defer file.Close()
		if encoding != "identity" {
			// ServeContent skips the length for on-the-fly compression. Our
			// representation is already encoded and its size is known.
			info, err := file.Stat()
			if err != nil {
				http.Error(w, "cannot read embedded asset", http.StatusInternalServerError)
				return
			}

			w.Header().Set("Content-Encoding", encoding)
			w.Header().Set("Content-Length", strconv.FormatInt(info.Size(), 10))
		}

		if entry.Immutable {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}

		w.Header().Set("ETag", `"`+tag+`"`)
		// Use the original name for MIME detection, including on .br and .gz.
		http.ServeContent(w, r, name, time.Time{}, file)
	})
	return result, nil
}

func encodingWeight(item string) (string, float64) {
	name, params, weighted := strings.Cut(item, ";")
	name = strings.ToLower(strings.TrimSpace(name))
	if !weighted {
		return name, 1
	}

	key, value, _ := strings.Cut(params, "=")
	weight, err := strconv.ParseFloat(strings.TrimSpace(value), 64)
	if strings.EqualFold(strings.TrimSpace(key), "q") && err == nil && weight > 0 && weight <= 1 {
		return name, weight
	}
	return name, 0
}

// Prefer Brotli on ties. Implicit identity is a fallback unless expressly
// forbidden by identity;q=0 or by *;q=0 without a more specific identity.
func (a asset) negotiate(headers []string) string {
	br, gzip, identity, wildcard := -1.0, -1.0, -1.0, -1.0
	for _, header := range headers {
		for _, item := range strings.Split(header, ",") {
			name, q := encodingWeight(item)
			switch name {
			case "br":
				br = q
			case "gzip", "x-gzip":
				gzip = q
			case "identity":
				identity = q
			case "*":
				wildcard = q
			}
		}
	}

	if br < 0 {
		br = wildcard
	}
	if gzip < 0 {
		gzip = wildcard
	}
	if a.Brotli == "" {
		br = 0
	}
	if a.Gzip == "" {
		gzip = 0
	}

	switch {
	case br > 0 && br >= gzip && br >= identity:
		return "br"
	case gzip > 0 && gzip >= identity:
		return "gzip"
	case identity > 0 || (identity < 0 && wildcard != 0):
		return "identity"
	default:
		return ""
	}
}
