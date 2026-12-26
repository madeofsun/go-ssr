package example

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
	"github.com/madeofsun/go-ssr/packages/runtime/go/routine"
)

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

var cleaned atomic.Int32

func TestShadowedFilterParameter(t *testing.T) {
	rows := []Row{{Name: "one"}, {Name: "two"}}
	if got := DuplicateCount(rows, &rows[0]); got != 0 {
		t.Fatalf("distinct rows yielded %v duplicates", got)
	}
}

func TestConciseResultCallsAndExplicitBooleanGuards(t *testing.T) {
	rows := []Row{{Name: "one"}, {Name: "two"}}
	if got, err := SelectedStamp(t.Context(), nil, rows); err != nil || got != "1970-01-01T00:00:00.001Z" {
		t.Fatal(got, err)
	}
	if timedOut, err := CapturedDeadline(t.Context(), nil, 0); err != nil || !timedOut {
		t.Fatal(timedOut, err)
	}
	if timedOut, err := CapturedDeadline(t.Context(), nil, 1000); err != nil || timedOut {
		t.Fatal(timedOut, err)
	}
}

func TestFailureClassification(t *testing.T) {
	for range 100 {
		if ok, err := CompetingFailures(t.Context(), nil); !ok || err != nil {
			t.Fatal("competing task errors", ok, err)
		}
	}
	if ok, err := EmptyResults(t.Context(), nil); !ok || err != nil {
		t.Fatal("successful zero values", ok, err)
	}
	if ok, err := CaptureTimeout(t.Context(), nil); !ok || err != nil {
		t.Fatal("task timeout", ok, err)
	}
	if ok, err := CaptureGroup(t.Context(), nil); !ok || err != nil {
		t.Fatal("group failure", ok, err)
	}
}

func TestNestedResultKeepsInnerFailureSeparateFromTimeout(t *testing.T) {
	got, err := NestedCount(t.Context(), nil, 1000, false)
	if err != nil || !got.OK || !got.Value.OK || got.Value.Value != 0 {
		t.Fatal(got, err)
	}
	got, err = NestedCount(t.Context(), nil, 1000, true)
	if err != nil || !got.OK || got.Value.OK || got.Value.Err == nil || got.Value.Err.Error() != "count failed" {
		t.Fatal(got, err)
	}
	got, err = NestedCount(t.Context(), nil, 0, false)
	if err != nil || got.OK || got.Value != nil || got.Err != context.DeadlineExceeded {
		t.Fatal(got, err)
	}
}

func TestNestedWideningPreservesFailureDepth(t *testing.T) {
	got, err := WidenedNestedCount(t.Context(), nil, 0, false)
	if err != nil || got.OK || got.Value != nil || got.Err != context.DeadlineExceeded {
		t.Fatal(got, err)
	}
	got, err = WidenedNestedCount(t.Context(), nil, 1000, true)
	if err != nil || !got.OK || got.Value.OK || got.Value.Value != nil || got.Value.Err == nil || got.Value.Err.Error() != "count failed" {
		t.Fatal(got, err)
	}
}

func TestNestedBranchesPreserveZeroAbsenceAndFailure(t *testing.T) {
	type loader func(context.Context, *data.Client, bool, bool) (*routine.Result[*routine.Result[*float64]], error)
	for name, load := range map[string]loader{"returns": ChooseNestedCount, "ternary": SelectNestedCount} {
		t.Run(name, func(t *testing.T) {
			got, err := load(t.Context(), nil, false, false)
			if err != nil || !got.OK || !got.Value.OK || got.Value.Value == nil || *got.Value.Value != 0 {
				t.Fatal(got, err)
			}
			got, err = load(t.Context(), nil, true, false)
			if err != nil || !got.OK || !got.Value.OK || got.Value.Value != nil {
				t.Fatal(got, err)
			}
			got, err = load(t.Context(), nil, false, true)
			if err != nil || !got.OK || got.Value.OK || got.Value.Err == nil || got.Value.Err.Error() != "count failed" {
				t.Fatal(got, err)
			}
		})
	}
}

func TestOptionalResultPreservesZeroAndFailure(t *testing.T) {
	got, err := WidenedCount(t.Context(), nil, false)
	if err != nil || !got.OK || got.Value == nil || *got.Value != 0 || got.Err != nil {
		t.Fatal(got, err)
	}
	got, err = WidenedCount(t.Context(), nil, true)
	if err != nil || got.OK || got.Value != nil || got.Err == nil || got.Err.Error() != "count failed" {
		t.Fatal(got, err)
	}
}

func TestInferredResultPreservesZeroAbsenceAndFailure(t *testing.T) {
	got, err := ChooseCount(t.Context(), nil, false, false)
	if err != nil || !got.OK || got.Value == nil || *got.Value != 0 {
		t.Fatal(got, err)
	}
	got, err = ChooseCount(t.Context(), nil, true, false)
	if err != nil || !got.OK || got.Value != nil {
		t.Fatal(got, err)
	}
	got, err = ChooseCount(t.Context(), nil, false, true)
	if err != nil || got.OK || got.Err == nil || got.Err.Error() != "count failed" {
		t.Fatal(got, err)
	}
}

func TestSharedSnapshot(t *testing.T) {
	rows := []Row{{Name: "one"}, {Name: "keep"}}
	input := &Snapshot{Main: &rows[0], Rows: rows[:1]}
	var calls sync.WaitGroup

	for range 16 {
		calls.Go(func() {
			got, err := Copies(t.Context(), nil, input)
			if err != nil || got.Primary == input.Main || got.Primary.Name != "one!" || got.Label != "one:2" {
				t.Errorf("copy returned %v, %v", got, err)
			}
		})
	}

	calls.Wait()
	if rows[0].Name != "one" || rows[1].Name != "keep" {
		t.Fatal("snapshot or spare slice capacity modified", rows)
	}
}

func observe(format func(float64) string, stage float64) string {
	if stage == 6 {
		cleaned.Add(1)
	}
	return format(stage)
}

func TestParallel(t *testing.T) {
	cleaned.Store(0)
	client, err := data.NewClient("https://example.test", 5*time.Second)
	if err != nil {
		t.Fatal(err)
	}

	failure := errors.New("label failed")
	first := make(chan struct{})

	second := make(chan struct{})
	blocked := make(chan struct{})

	started := make(chan struct{}, 2)
	old := http.DefaultTransport
	defer func() { http.DefaultTransport = old }()

	http.DefaultTransport = transport(func(r *http.Request) (*http.Response, error) {
		key := r.URL.Query().Get("key")
		var wait <-chan struct{}

		switch key {
		case "reverse":
			close(first)
			wait = second
		case "reverse-label":
			wait = first
		case "slow":
			close(blocked)
			<-r.Context().Done()
			return nil, r.Context().Err()
		case "slow-label":
			wait = blocked
		case "cancel", "cancel-label":
			started <- struct{}{}
			<-r.Context().Done()
			return nil, r.Context().Err()
		case "missing-extra", "fail-label":
			return nil, failure
		}

		if wait != nil {
			select {
			case <-wait:
			case <-r.Context().Done():
				return nil, r.Context().Err()
			}
		}

		if key == "slow-label" {
			return nil, failure
		}
		if key == "reverse-label" {
			close(second)
		}

		body := `{"name":"` + key + `"}`
		return &http.Response{StatusCode: http.StatusOK, Header: http.Header{"Content-Type": {"application/json"}},
			Body: io.NopCloser(strings.NewReader(body))}, nil
	})

	root := t.Context()
	if got, err := LabelFor(root, client, "missing"); got != "missing:fallback" || err != nil {
		t.Fatal(got, err)
	}
	if got, err := LabelFor(root, client, "present"); got != "present:present-extra" || err != nil {
		t.Fatal(got, err)
	}
	if got, err := RowResult(root, client, "fail-label"); err != nil || got.OK || !errors.Is(got.Err, failure) {
		t.Fatal(got, err)
	}
	if got, err := WidenedRow(root, client, "ok"); err != nil || got == nil || got.Name != "ok" {
		t.Fatal(got, err)
	}
	if got, err := WidenedRow(root, client, "fail-label"); err != nil || got != nil {
		t.Fatal(got, err)
	}
	for _, load := range []func(context.Context, *data.Client, string) (*routine.Result[*Row], error){WidenedHelper, WidenedTimeout, ChooseRow} {
		if got, err := load(root, client, "ok"); err != nil || !got.OK || got.Value.Name != "ok" {
			t.Fatal(got, err)
		}
		if got, err := load(root, client, "fail-label"); err != nil || got.OK || !errors.Is(got.Err, failure) {
			t.Fatal(got, err)
		}
	}
	if got, err := ChooseRow(root, client, ""); err != nil || !got.OK || got.Value != nil {
		t.Fatal(got, err)
	}
	if got, err := CheckedRow(root, client, "fail-label"); got != nil || !errors.Is(err, failure) {
		t.Fatal(got, err)
	}
	if got, err := CheckedRow(root, client, "ok"); err != nil || got.Name != "ok" {
		t.Fatal(got, err)
	}

	ctx, cancel := context.WithCancel(root)
	defer cancel()

	done := make(chan error, 1)
	go func() {
		_, err := PairFor(ctx, client, "cancel")
		done <- err
	}()
	<-started
	<-started
	pair, err := PairFor(root, client, "reverse")
	if err != nil || pair.Primary.Name != "reverse" || pair.Label != "reverse-label" {
		t.Fatalf("unexpected pair %v, error %v", pair, err)
	}

	cancel()
	if err := <-done; !errors.Is(err, context.Canceled) || cleaned.Load() != 1 {
		t.Fatalf("parent cancellation: %v, cleanups %d", err, cleaned.Load())
	}
	resultCtx, stop := context.WithCancel(root)
	defer stop()
	go func() {
		_, err := RowResult(resultCtx, client, "cancel")
		done <- err
	}()
	<-started
	stop()
	if err := <-done; !errors.Is(err, context.Canceled) {
		t.Fatalf("result swallowed cancellation: %v", err)
	}

	if pair, err := PairFor(root, client, "slow"); pair != nil || err != routine.ErrParallel || cleaned.Load() != 2 {
		t.Fatalf("sibling failure: %v, %v, cleanups %d", pair, err, cleaned.Load())
	}
	if got, err := WithFallback(root, client, "missing"); err != nil || got != "missing:fallback" {
		t.Fatal(got, err)
	}
	if got, err := WithFallback(root, client, "present"); err != nil || got != "present:present-extra" {
		t.Fatal(got, err)
	}
	if got, err := AfterFailure(root, client, "fail"); err != nil || got != "backup" {
		t.Fatal(got, err)
	}
	if got, err := AfterFailure(root, client, "present"); err != nil || got != "ok" {
		t.Fatal(got, err)
	}
}
