package ssr

import (
	"context"
	"errors"
	"reflect"
	"testing"

	"github.com/madeofsun/go-ssr/go-forks/colada"
	"github.com/madeofsun/go-ssr/packages/runtime/go/apperror"
	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
)

func TestScheduledSubtreesPublishInVisitOrder(t *testing.T) {
	for _, order := range [][]string{{"first", "second"}, {"second", "first"}} {
		t.Run(order[0]+" finishes first", func(t *testing.T) {
			var out Buffer
			out.SetRequest(t.Context(), nil)
			started, completed := make(chan string, 2), make(chan string, 2)
			release := map[string]chan struct{}{"first": make(chan struct{}), "second": make(chan struct{})}

			for _, name := range []string{"first", "second"} {
				out.WriteString("[")
				out.Schedule(func(child *Buffer) {
					defer child.EnterSetup("item")()
					value := Await(child, "label", func(ctx context.Context, _ *data.Client) (string, error) {
						started <- name
						select {
						case <-release[name]:
							return name, nil
						case <-ctx.Done():
							return "", ctx.Err()
						}
					})
					child.UseHead(Head{Title: Some(value)})
					child.WriteString(value)
					child.Teleport("#status", false, func() { child.WriteString(value) })
					completed <- name
				})
				out.WriteString("]")
			}

			<-started
			<-started
			for _, name := range order {
				close(release[name])
				if actual := <-completed; actual != name {
					t.Fatalf("completed %s, expected %s", actual, name)
				}
			}
			out.Finish()

			if title, _ := out.HeadHTML(); title == nil || *title != "second" {
				t.Fatal("wrong head order")
			}
			const source = "<!--teleport start--><!--teleport end-->"
			const target = "<!--teleport start anchor-->"
			const end = "<!--teleport anchor-->"
			if got := out.String(); got != "[first"+source+"][second"+source+"]" {
				t.Fatal(got)
			}
			if got := out.Teleports()["#status"]; got != target+"first"+end+target+"second"+end {
				t.Fatal(got)
			}
			want := map[string]any{"/0@item:label": "first", "/1@item:label": "second"}
			if got := out.SetupData(); !reflect.DeepEqual(got, want) {
				t.Fatal(got)
			}
		})
	}
}

func TestScheduledFailureCancelsAndWaitsForSiblingCleanup(t *testing.T) {
	var out Buffer
	out.SetRequest(t.Context(), nil)
	started := make(chan struct{})
	cleaned := make(chan struct{})
	failure := errors.New("render failed")

	out.Schedule(func(child *Buffer) {
		defer child.EnterSetup("slow")()
		Await(child, "label", func(ctx context.Context, _ *data.Client) (string, error) {
			defer close(cleaned)
			close(started)
			<-ctx.Done()
			return "", ctx.Err()
		})
	})
	out.Schedule(func(child *Buffer) {
		defer child.EnterSetup("broken")()
		<-started
		child.Teleport("#status", false, func() { child.WriteString("discard") })
		Await(child, "label", func(context.Context, *data.Client) (string, error) {
			return "", failure
		})
	})
	out.Finish()

	select {
	case <-cleaned:
	default:
		t.Fatal("returned before sibling cleanup")
	}
	if !errors.Is(out.Err(), failure) || out.Teleports() != nil || out.SetupData() != nil {
		t.Fatal(out.Err(), out.Teleports(), out.SetupData())
	}
}

func TestFailedBoundaryDiscardsHead(t *testing.T) {
	var out Buffer
	out.SetRequest(t.Context(), nil)
	out.UseHead(Head{Title: Some("parent")})

	out.ErrorBoundary(func(*Buffer, string) {
		out.UseHead(Head{Title: Some("failed"), Meta: []Meta{{Name: "description", Content: "private"}}})
		out.Fail(errors.New("failed"))
	}, nil)

	if title, tags := out.HeadHTML(); title == nil || *title != "parent" || tags != "" {
		t.Fatalf("unexpected head %v %s", title, tags)
	}
}

func TestErrorBoundaryDiscardsQueryStateBesideSuccessfulSibling(t *testing.T) {
	var out Buffer
	out.SetRequest(t.Context(), nil)
	failedStarted, siblingStarted := make(chan struct{}), make(chan struct{})

	out.Schedule(func(panel *Buffer) {
		panel.ErrorBoundary(
			func(child *Buffer, _ string) {
				UseQuery(child, colada.Options[string]{
					Key: []string{"discarded"},
					Query: func(context.Context, *data.Client) (string, error) {
						close(failedStarted)
						<-siblingStarted
						return "discarded", nil
					},
				})
				child.SlotContent()
				child.WriteString("discarded")
				defer child.EnterSetup("item")()
				Await(child, "label", func(context.Context, *data.Client) (string, error) {
					return "", apperror.New(403, "Restricted")
				})
			},
			func(child *Buffer, _ string, props *BoundarySlot) {
				child.SlotText(props.Error.StatusMessage)
			},
		)
	})
	out.Schedule(func(child *Buffer) {
		defer child.EnterSetup("item")()
		state := UseQuery(child, colada.Options[string]{
			Key: []string{"successful"},
			Query: func(context.Context, *data.Client) (string, error) {
				close(siblingStarted)
				<-failedStarted
				return "preserved", nil
			},
		})
		child.WriteString(state.Data)
	})
	out.Finish()

	if got := out.String(); out.Err() != nil || got != "<!--[-->Restricted<!--]-->preserved" {
		t.Fatal(got, out.Err())
	}
	if items := out.QueryCache().Snapshot(); len(items) != 1 || items[0].Data != "preserved" {
		t.Fatal(items)
	}
	want := map[string]any{"/0@ErrorBoundary:!error": apperror.New(403, "Restricted")}
	if got := out.SetupData(); !reflect.DeepEqual(got, want) {
		t.Fatal(got)
	}
}
