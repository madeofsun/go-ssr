package ssr

import (
	"context"
	"errors"
	"reflect"
	"testing"
	"testing/synctest"

	"github.com/madeofsun/go-ssr/go-forks/colada"
	router "github.com/madeofsun/go-ssr/go-forks/vue-router"
	"github.com/madeofsun/go-ssr/packages/runtime/go/apperror"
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

func TestErrorBoundaryIsolatesOutputsAndSiblingKeys(t *testing.T) {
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
	out.ErrorBoundary(func(*Buffer, string) {
		out.SlotContent()
		load("second", nil)
		portal("two")
		out.ErrorBoundary(func(*Buffer, string) {
			out.SlotContent()
			load("discard", nil)
			portal("discard")
			load("", errors.New("private upstream error"))
		}, func(*Buffer, string, *BoundarySlot) {
			out.SlotContent()
			load("fallback", nil)
			portal("three")
		})

		load("third", nil)
	}, func(*Buffer, string, *BoundarySlot) {
		t.Fatal("inner failure reached outer boundary")
	})

	load("last", nil)
	const marker = "<!--teleport start--><!--teleport end-->"
	nested := FragmentStart + "fallback" + marker + FragmentEnd
	panel := FragmentStart + "second" + marker + nested + "third" + FragmentEnd
	if out.Err() != nil || out.String() != "first"+marker+panel+"last" {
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
		"/0@item:label":                                 "first",
		"/1@ErrorBoundary/0@item:label":                 "second",
		"/1@ErrorBoundary/1@ErrorBoundary:!error":       apperror.New(500, "Internal Server Error"),
		"/1@ErrorBoundary/1@ErrorBoundary/0@item:label": "fallback",
		"/1@ErrorBoundary/2@item:label":                 "third",
		"/2@item:label":                                 "last",
	}) {
		t.Fatal(out.SetupData())
	}
}

func TestBoundaryReportsOriginalCauseOnceAndPublishesOnlyPublicMessages(t *testing.T) {
	private := errors.New("private upstream error")
	failed := apperror.WithDetails(403, "Forbidden", "Edit denied", apperror.WithDetails(403, "", "Read only", private))
	var reports []error
	ctx := WithBoundaryReporter(t.Context(), func(_ context.Context, err error) { reports = append(reports, err) })
	var out Buffer
	out.SetRequest(ctx, nil)

	out.ErrorBoundary(func(*Buffer, string) { out.Fail(failed) }, func(_ *Buffer, _ string, slot *BoundarySlot) {
		if slot.Error.Message != "Edit denied: Read only" || slot.Error.Cause != nil {
			t.Fatal(slot.Error)
		}
	})

	if out.Err() != nil || len(reports) != 1 || !errors.Is(reports[0], private) {
		t.Fatal(out.Err(), reports)
	}
}

func TestErrorBoundaryPropagatesFallbackFailure(t *testing.T) {
	var out Buffer
	out.SetRequest(t.Context(), nil)
	out.ErrorBoundary(func(*Buffer, string) {
		out.SlotContent()
		out.ErrorBoundary(func(*Buffer, string) {
			out.Fail(errors.New("failed"))
		}, func(*Buffer, string, *BoundarySlot) {
			out.WriteString("discard")
			out.Fail(errors.New("failed again"))
		})
	}, func(*Buffer, string, *BoundarySlot) {
		out.WriteString("outer")
	})

	want := map[string]any{"/0@ErrorBoundary:!error": apperror.New(500, "Internal Server Error")}
	if out.Err() != nil || out.String() != FragmentStart+"outer"+FragmentEnd || !reflect.DeepEqual(out.SetupData(), want) {
		t.Fatal(out.Err(), out.String(), out.SetupData())
	}
}

func TestErrorBoundaryDoesNotRecoverCancellation(t *testing.T) {
	var out Buffer
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	out.SetRequest(ctx, nil)
	out.ErrorBoundary(func(*Buffer, string) {
		out.WriteString("discard")
		Await(&out, "load", func(context.Context, *data.Client) (string, error) {
			cancel()
			return "data", nil
		})
	}, func(*Buffer, string, *BoundarySlot) {
		t.Fatal("rendered a fallback after cancellation")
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

	out.ErrorBoundary(func(*Buffer, string) {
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
	}, nil)
	items := out.QueryCache().Snapshot()
	if out.Err() != nil || router.AppFrom(ctx).Queries != out.QueryCache() || len(items) != 1 || items[0].Data != "ready" {
		t.Fatal(out.Err(), items)
	}
}

func TestPrefetchQueriesStartTogetherAfterSetup(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var out Buffer
		out.SetRequest(t.Context(), nil)
		var pending QueryBatch
		first, second := make(chan struct{}), make(chan struct{})
		read := func(key string, start, peer chan struct{}) *colada.State[string] {
			return PrefetchQuery(&out, &pending, colada.Options[string]{Key: []string{key}, Query: func(context.Context, *data.Client) (string, error) {
				close(start)
				<-peer
				return key, nil
			}})
		}
		left := read("left", first, second)
		right := read("right", second, first)
		if left.Status != "pending" || right.Status != "pending" {
			t.Fatal("expected cold setup")
		}
		pending.Resolve(&out)
		if out.Err() != nil || left.Data != "left" || right.Data != "right" {
			t.Fatalf("states after render: %v %v %v", left, right, out.Err())
		}
	})
}
