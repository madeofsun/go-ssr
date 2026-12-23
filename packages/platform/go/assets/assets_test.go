package assets

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"testing/fstest"
)

func TestNegotiate(t *testing.T) {
	both := asset{Brotli: "br", Gzip: "gz"}
	for _, tc := range []struct {
		accept string
		want   string
	}{
		{"", "identity"},
		{"compress, deflate", "identity"},
		{"gzip, br", "br"},
		{"BR; Q=0.1, GZip; q=0.9", "gzip"},
		{"br;q=0, *", "gzip"},
		{"gzip;q=0.5, identity;q=1", "identity"},
		{"*;q=0, gzip;q=1", "gzip"},
		{"*;q=0, identity;q=0.1", "identity"},
		{"*;q=0", ""},
		{"br;q=0, gzip;q=0, identity;q=0", ""},
		{"br;q=bad, gzip;q=2", "identity"},
	} {
		if got := both.negotiate([]string{tc.accept}); got != tc.want {
			t.Errorf("%q: got %q, want %q", tc.accept, got, tc.want)
		}
	}

	plain := asset{}
	if plain.negotiate([]string{"br, gzip"}) != "identity" || plain.negotiate([]string{"br, identity;q=0"}) != "" {
		t.Error("unavailable encodings must not be selected")
	}
	if both.negotiate([]string{"gzip", "br"}) != "br" {
		t.Error("expected negotiation across all Accept-Encoding fields")
	}
}

func TestIndexedAssets(t *testing.T) {
	files := fstest.MapFS{
		"asset-index.json":  {Data: []byte(`{"/assets/view.js":{"identity":"a","gzip":"b","immutable":true}}`)},
		"assets/view.js":    {Data: []byte("identity bytes")},
		"assets/view.js.gz": {Data: []byte("encoded bytes")},
	}

	h, err := New(files)
	if err != nil {
		t.Fatal(err)
	}

	for _, tc := range []struct {
		method, path, encoding, byteRange string
		status                            int
		want                              string
	}{
		{"GET", "/assets/view.js", "gzip", "bytes=0-2", 206, "enc"},
		{"HEAD", "/assets/view.js", "gzip", "", 200, ""},
		{"GET", "/assets/view.js", "br", "", 200, "identity bytes"},
		{"GET", "/assets/view.js", "br, identity;q=0", "", 406, ""},
		{"POST", "/assets/view.js", "", "", 405, ""},
		{"GET", "/assets/view.js.gz", "", "", 404, ""},
		{"GET", "/assets/", "", "", 404, ""},
		{"GET", "/assets/missing.js", "", "", 404, ""},
	} {
		r := httptest.NewRequest(tc.method, tc.path, nil)
		r.Header.Set("Accept-Encoding", tc.encoding)
		r.Header.Set("Range", tc.byteRange)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != tc.status || (w.Code < 400 && w.Body.String() != tc.want) {
			t.Errorf("%+v: got %d %q", tc, w.Code, w.Body.String())
		}
		if w.Code >= 400 && w.Header().Get("Cache-Control") != "" {
			t.Errorf("error response inherited cache policy: %v", w.Header())
		}
		if tc.method == http.MethodHead && w.Header().Get("Content-Length") != "13" {
			t.Errorf("wrong HEAD length: %v", w.Header())
		}
	}
}
