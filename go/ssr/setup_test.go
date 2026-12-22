package ssr

import (
	"context"
	"errors"
	"reflect"
	"testing"

	"vue-go-ssr/go/data"
)

func TestSetupFrames(t *testing.T) {
	var out Buffer
	ctx := t.Context()
	client := new(data.Client)
	out.SetRequest(ctx, client)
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
