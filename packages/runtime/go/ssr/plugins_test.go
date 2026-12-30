package ssr

import (
	"context"
	"reflect"
	"strings"
	"testing"

	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
)

func TestPluginValueRejectsMissingOrMismatchedServices(t *testing.T) {
	var out Buffer
	out.SetRequest(WithServices(t.Context(), Services{"answer": float64(42)}), nil)

	if got := PluginValue[float64](&out, "answer"); got != 42 || out.Err() != nil {
		t.Fatalf("answer = %v, error = %v", got, out.Err())
	}

	for _, key := range []string{"answer", "missing"} {
		var invalid Buffer
		invalid.SetRequest(WithServices(t.Context(), Services{"answer": float64(42)}), nil)

		PluginValue[string](&invalid, key)
		if invalid.Err() == nil {
			t.Errorf("expected a render error for %s", key)
		}
	}
}

func TestRecordFunctionRejectsIncompatibleProviderWithoutCallingIt(t *testing.T) {
	type User struct{ Name string }
	var out Buffer
	out.SetRequest(WithServices(t.Context(), Services{
		"profile": func(user *User) *User { t.Fatal("called incompatible provider"); return user },
	}), nil)
	type Product struct{ Price float64 }
	read := PluginValue[func(*Product) *Product](&out, "profile")
	_ = read(&Product{}).Price
	if out.Err() == nil {
		t.Fatal("missing provider mismatch")
	}
}

func TestRecordArraysPreserveOptionalAndNestedValues(t *testing.T) {
	type Book struct{ Title string }
	type Shelf struct{ Books *[]Book }
	type item = struct {
		Title string `json:"title"`
	}
	type shelf = struct {
		Books *[]item `json:"books,omitempty"`
	}
	out := LoaderBuffer(WithServices(t.Context(), Services{
		"shelves": func(values []Shelf) []Shelf { return values },
	}))
	shelves := PluginValue[func([]shelf) []shelf](out, "shelves")

	input := []shelf{
		{},
		{Books: &[]item{}},
		{Books: &[]item{{Title: "one"}, {Title: "two"}}},
	}

	got := shelves(input)

	if err := out.Err(); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(got, input) {
		t.Fatalf("expected omitted, empty and ordered arrays to survive the round trip, got %+v", got)
	}
}

func TestRecordArraySignatureCheckedBeforeCallingProvider(t *testing.T) {
	type Book struct{ Title string }
	type Other struct{ Title float64 }
	providers := Services{
		"wrongInput": func([]Other) []Book {
			t.Fatal("called with incompatible input")
			return nil
		},
		"wrongResult": func([]Book) []Other {
			t.Fatal("called with incompatible result")
			return nil
		},
		"untyped": func([]any) []Book {
			t.Fatal("called an untyped provider")
			return nil
		},
	}
	for key := range providers {
		out := LoaderBuffer(WithServices(t.Context(), providers))
		read := PluginValue[func([]Book) []Book](out, key)
		read([]Book{})

		if out.Err() == nil {
			t.Errorf("missing provider mismatch for %s", key)
		}
	}
}

func TestPluginLoaderForwardsCancellationAndRejectsLateOutput(t *testing.T) {
	type loader = func(context.Context) (string, error)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	var out Buffer
	out.SetRequest(WithServices(ctx, Services{"read": loader(func(active context.Context) (string, error) {
		cancel()
		if active.Err() == nil {
			t.Fatal("missing cancellation")
		}
		return "late", nil
	})}), nil)
	value := Await(&out, "read", func(ctx context.Context, _ *data.Client) (string, error) {
		return PluginLoader[loader](ctx, "read")(ctx)
	})
	if value != "" || out.Err() != context.Canceled || len(out.SetupData()) != 0 {
		t.Fatal(value, out.Err(), out.SetupData())
	}
}

func TestRecursivePluginRecords(t *testing.T) {
	type Category struct {
		Label    string
		Children []Category
		Next     *Category
	}
	type view struct {
		Label    string
		Children []view
		Next     *view
	}
	leaf := &Category{Label: "leaf"}
	tree := &Category{Label: "root", Children: []Category{{Next: leaf}, {Next: leaf}}}
	out := LoaderBuffer(WithServices(t.Context(), Services{
		"root": tree,
		"echo": func(item *Category) *Category { return item },
	}))

	root := PluginValue[*view](out, "root")
	echo := PluginValue[func(*view) *view](out, "echo")
	got := echo(root)

	if err := out.Err(); err != nil {
		t.Fatal(err)
	}
	if got.Label != "root" || len(got.Children) != 2 || got.Children[0].Next.Label != "leaf" || got.Children[1].Next.Label != "leaf" || got.Next != nil {
		t.Fatalf("shared leaves were lost: %+v", got)
	}
}

func TestRecursivePluginSignatureChecksFieldsAfterBackReference(t *testing.T) {
	type Input struct {
		Next  *Input
		Label string
	}
	type Other struct {
		Next  *Other
		Label float64
	}
	out := LoaderBuffer(WithServices(t.Context(), Services{
		"read": func(item *Other) string { t.Fatal("called an incompatible provider"); return "" },
	}))

	PluginValue[func(*Input) string](out, "read")(&Input{})

	if out.Err() == nil {
		t.Fatal("expected a signature mismatch")
	}
}

func TestRecursivePluginRejectsCyclicValues(t *testing.T) {
	type Node struct {
		Next     *Node
		Children []Node
	}
	type view struct {
		Next     *view
		Children []view
	}
	node := &Node{}
	node.Next = node
	nodes := []Node{{}}
	nodes[0].Children = nodes
	ctx := WithServices(t.Context(), Services{
		"root": node,
		"read": func() []Node { return nodes },
		"load": func(context.Context) (*Node, error) { return node, nil },
	})

	check := func(err error) {
		t.Helper()
		if err == nil || !strings.Contains(err.Error(), "cyclic value") {
			t.Fatalf("expected a cyclic value error, got %v", err)
		}
	}
	direct := LoaderBuffer(ctx)
	PluginValue[*view](direct, "root")
	check(direct.Err())

	sync := LoaderBuffer(ctx)
	PluginValue[func() []view](sync, "read")()
	check(sync.Err())

	load := PluginLoader[func(context.Context) (*view, error)](ctx, "load")
	_, err := load(ctx)
	check(err)
}
