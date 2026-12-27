package ssr

import (
	"context"
	"errors"
	"reflect"
	"testing"

	"github.com/madeofsun/go-ssr/go-forks/colada"
	router "github.com/madeofsun/go-ssr/go-forks/vue-router"
	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
)

func TestSetupFrames(t *testing.T) {
	var out Buffer
	ctx := t.Context()
	client := new(data.Client)
	ctx = out.SetRequest(ctx, client)
	if app := router.AppFrom(ctx); app.Pinia != &out.Pinia || app.Client != client {
		t.Fatal("wrong app")
	}

	load := func(v string) {
		got := Await(&out, "text", func(c context.Context, d *data.Client) (string, error) {
			if c != ctx || d != client {
				t.Fatal("wrong request")
			}
			return v, nil
		})
		if got != v {
			t.Fatal(got)
		}
	}

	first := out.EnterSetup("item")
	load("a")
	nested := out.EnterSetup("item")
	load("inside")
	nested()
	first()
	second := out.EnterSetup("item")
	load("b")
	second()
	expected := map[string]any{"/0@item:text": "a", "/0@item/0@item:text": "inside", "/1@item:text": "b"}
	if out.Err() != nil || !reflect.DeepEqual(out.SetupData(), expected) {
		t.Fatal(out.Err(), out.SetupData())
	}
}

func TestSetupFailure(t *testing.T) {
	for _, mode := range []string{"before", "during", "error", "missing request"} {
		t.Run(mode, func(t *testing.T) {
			var out Buffer
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			if mode != "missing request" {
				out.SetRequest(ctx, nil)
			}
			defer out.EnterSetup("async")()
			if mode == "before" {
				cancel()
			}

			fault := errors.New("loader failed")
			run := func(c context.Context, _ *data.Client) (string, error) {
				if c.Err() != nil {
					t.Fatal("started after cancellation")
				}
				if mode == "during" {
					cancel()
				}
				return "private", fault
			}

			Await(&out, "result", run)
			Await(&out, "later", func(context.Context, *data.Client) (int, error) { t.Fatal("ran after failure"); return 0, nil })
			if out.SetupData() != nil || out.Err() == nil {
				t.Fatal("published incomplete data")
			}
			if mode == "error" && !errors.Is(out.Err(), fault) {
				t.Fatal(out.Err())
			}
			if (mode == "before" || mode == "during") && !errors.Is(out.Err(), context.Canceled) {
				t.Fatal(out.Err())
			}
		})
	}
}

func TestCaptureIsolatesOutputsAndSiblingKeys(t *testing.T) {
	var out Buffer
	out.SetRequest(t.Context(), nil)
	load := func(value string, err error) {
		defer out.EnterSetup("item")()
		out.WriteString(Await(&out, "label", func(context.Context, *data.Client) (string, error) {
			return value, err
		}))
	}

	portal := func(text string) {
		out.Teleport("#status", false, func() { out.WriteString(text) })
	}
	load("first", nil)
	portal("one")
	out.Capture("panel", func(failed bool) {
		if failed {
			t.Fatal("inner failure reached outer boundary")
		}
		load("second", nil)
		portal("two")
		out.Capture("nested", func(failed bool) {
			if failed {
				load("fallback", nil)
				portal("three")
				return
			}
			load("discard", nil)
			portal("discard")
			load("", errors.New("private upstream error"))
		})

		load("third", nil)
	})

	load("last", nil)
	const marker = "<!--teleport start--><!--teleport end-->"
	if out.Err() != nil || out.String() != "first"+marker+"second"+marker+"fallback"+marker+"thirdlast" {
		t.Fatal(out.Err(), out.String())
	}

	want := ""
	for _, s := range []string{"one", "two", "three"} {
		want += "<!--teleport start anchor-->" + s + "<!--teleport anchor-->"
	}
	if out.Teleports()["#status"] != want {
		t.Fatal(out.Teleports())
	}

	if !reflect.DeepEqual(out.SetupData(), map[string]any{
		"/0@item:label": "first", "/1@panel/0@item:label": "second",
		"/1@panel/1@nested:!failed": true, "/1@panel/1@nested/0@item:label": "fallback",
		"/1@panel/2@item:label": "third", "/2@item:label": "last",
	}) {
		t.Fatal(out.SetupData())
	}
}

func TestCapturePropagatesFallbackFailure(t *testing.T) {
	var out Buffer
	out.SetRequest(t.Context(), nil)
	out.Capture("outer", func(failed bool) {
		if failed {
			out.WriteString("outer")
			return
		}
		out.Capture("inner", func(bool) {
			out.WriteString("discard")
			Await(&out, "load", func(context.Context, *data.Client) (string, error) {
				return "", errors.New("failed again")
			})
		})
	})

	if out.Err() != nil || out.String() != "outer" ||
		!reflect.DeepEqual(out.SetupData(), map[string]any{"/0@outer:!failed": true}) {
		t.Fatal(out.Err(), out.String(), out.SetupData())
	}
}

func TestCaptureDoesNotRecoverCancellation(t *testing.T) {
	var out Buffer
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	out.SetRequest(ctx, nil)
	out.Capture("panel", func(failed bool) {
		if failed {
			t.Fatal("rendered a fallback after cancellation")
		}
		out.WriteString("discard")
		Await(&out, "load", func(context.Context, *data.Client) (string, error) {
			cancel()
			return "data", nil
		})
	})

	if !errors.Is(out.Err(), context.Canceled) || out.String() != "" || out.SetupData() != nil {
		t.Fatal(out.Err(), out.String(), out.SetupData())
	}
}
func TestQueryCacheAcrossSetupBoundary(t *testing.T) {
	var out Buffer
	ctx := out.SetRequest(t.Context(), nil)
	options := colada.Options[string]{Key: []string{"public"}, StaleTimeMs: 60000}
	colada.Ensure(router.AppFrom(ctx).Queries, options).Seed("ready")
	if value := UseQuery(&out, options); value.Data != "ready" || out.SetupData() != nil {
		t.Fatal(value, out.SetupData())
	}

	out.Capture("child", func(failed bool) {
		if failed {
			return
		}
		colada.Ensure(out.QueryCache(), colada.Options[string]{Key: []string{"private"}}).Seed("discard")
		state := UseQuery(&out, colada.Options[string]{Key: []string{"failure"}, Query: func(context.Context, *data.Client) (string, error) {
			return "", errors.New("failed query")
		}})
		if state.Status != "error" || state.HasData || out.Err() != nil {
			t.Fatal(state, out.Err())
		}
		Await(&out, "failure", func(context.Context, *data.Client) (string, error) {
			return "", errors.New("failed setup")
		})
	})
	items := out.QueryCache().Snapshot()
	if out.Err() != nil || router.AppFrom(ctx).Queries != out.QueryCache() || len(items) != 1 || items[0].Data != "ready" {
		t.Fatal(out.Err(), items)
	}
}
