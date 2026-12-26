// Package data implements the Go transport for shared defineQuery declarations.
package data

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"time"

	"github.com/madeofsun/go-ssr/packages/runtime/go/routine"
)

const maxBodyBytes = 2 << 20

// Client can be shared across requests. It holds no user state or response cache.
type Client struct {
	origin url.URL
	http   *http.Client
}

func validOrigin(u *url.URL) bool {
	isHTTP := u.Scheme == "http" || u.Scheme == "https"
	rootPath := u.Path == "" || u.Path == "/"
	return isHTTP && u.Hostname() != "" && u.User == nil && rootPath && u.RawQuery == "" && u.Fragment == ""
}

func NewClient(origin string, timeout time.Duration) (*Client, error) {
	u, err := url.Parse(origin)
	if err != nil || !validOrigin(u) || timeout <= 0 {
		return nil, errors.New("expected an HTTP service origin and a positive timeout")
	}

	client := &http.Client{
		Timeout: timeout,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	return &Client{origin: *u, http: client}, nil
}

// Get is called by generated clients. Only the declared query parameters are
// sent upstream. Cookies, authorization headers and raw URLs are never copied.
func Get[T any](ctx context.Context, client *Client, path string, params url.Values) (*T, error) {
	if client == nil {
		return nil, errors.New("query requires a data client")
	}

	u := client.origin
	u.Path, u.RawQuery = path, params.Encode()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")

	if err := routine.Err(ctx); err != nil {
		return nil, err
	}
	raw, err := client.fetch(req)
	if err := routine.Check(ctx, err); err != nil {
		return nil, err
	}
	if !bytes.HasPrefix(bytes.TrimSpace(raw), []byte("{")) {
		return nil, errors.New("expected JSON record")
	}

	var result T
	if err := routine.Check(ctx, json.Unmarshal(raw, &result)); err != nil {
		return nil, err
	}
	return &result, nil
}

func (client *Client) fetch(req *http.Request) ([]byte, error) {
	// Measure the HTTP exchange through the body read. JSON decoding stays
	// outside the network interval, including during async component setup.
	trace, _ := req.Context().Value(traceKey{}).(*Trace)
	var start time.Time
	if trace != nil {
		start = time.Now()
	}

	resp, err := client.http.Do(req)
	var raw []byte
	if err == nil {
		raw, err = readBody(resp)
	}

	if trace != nil {
		call := Request{Start: start, End: time.Now(), Path: req.URL.EscapedPath()}
		if resp != nil {
			call.Status = resp.StatusCode
		}
		trace.record(call)
	}

	return raw, err
}

func readBody(resp *http.Response) ([]byte, error) {
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("upstream HTTP %d", resp.StatusCode)
	}

	kind, _, err := mime.ParseMediaType(resp.Header.Get("Content-Type"))
	if err != nil || kind != "application/json" {
		return nil, errors.New("expected JSON response")
	}

	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxBodyBytes+1))
	if err != nil {
		return nil, err
	}
	if len(raw) > maxBodyBytes {
		return nil, errors.New("JSON response too large")
	}
	return raw, nil
}
