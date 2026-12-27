package render

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"testing"

	"github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
	"github.com/madeofsun/go-ssr/samples/playground/.go-ssr/go"
	core "github.com/madeofsun/go-ssr/samples/playground/.go-ssr/go/core"
)

const testDir = "../../../../tests"

func readList(t testing.TB, filename string) core.ReadingList {
	t.Helper()
	data, err := os.ReadFile(filename)
	if err != nil {
		t.Fatal(err)
	}

	var state core.ReadingList
	if err := ssr.UnmarshalFresh(data, &state); err != nil {
		t.Fatal(err)
	}
	return state
}

func TestRender(t *testing.T) {
	files, err := filepath.Glob(testDir + "/fixtures/*.json")
	if err != nil || len(files) == 0 {
		t.Fatalf("cannot find Vue fixtures: %v", err)
	}

	for _, file := range files {
		name := strings.TrimSuffix(filepath.Base(file), ".json")
		t.Run(name, func(t *testing.T) {
			want, err := os.ReadFile(testDir + "/expected/" + name + ".html")
			if err != nil {
				t.Fatal(err)
			}

			out := &ssr.Buffer{Route: vueApp.MatchRoute("/" + name)}
			Page(out, readList(t, file))
			if got := out.String(); got != string(want) {
				t.Errorf("Go:  %s\nVue: %s", got, want)
			}
		})
	}
}

func TestPublicStateRoundTrip(t *testing.T) {
	var book core.Book
	const base = `"id":"123","title":"A","read":false`

	for _, tc := range []struct{ input, want string }{
		{`,"author":"Sam","rating":1.5`, `,"author":"Sam","rating":1.5`},
		{`,"author":null,"rating":null`, ""},
		{`,"author":"","rating":0`, `,"author":"","rating":0`},
		{"", ""},
	} {
		// Reuse the same destination to catch stale optional properties.
		data := "{" + base + tc.input + `,"private":"server-only"}`
		if err := ssr.UnmarshalFresh([]byte(data), &book); err != nil {
			t.Fatal(err)
		}

		encoded, err := json.Marshal(book)
		if err != nil {
			t.Fatal(err)
		}

		var want map[string]json.RawMessage
		if err := json.Unmarshal([]byte("{"+base+tc.want+"}"), &want); err != nil {
			t.Fatal(err)
		}

		var got map[string]json.RawMessage
		if err := json.Unmarshal(encoded, &got); err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("got %s for %s", encoded, data)
		}
	}

	if err := ssr.UnmarshalFresh([]byte(`{"title":null}`), &book); err != nil || book != (core.Book{}) {
		t.Fatalf("expected a zero-valued book, got %+v, %v", book, err)
	}

	for _, data := range []string{`null`, `{"books":null}`, `{"books":[null]}`,
		`{"books":[{"rating":"4.25"}]}`, `{"books":[{"read":1}]}`} {
		var state core.ReadingList
		if err := ssr.UnmarshalFresh([]byte(data), &state); err == nil {
			t.Fatalf("accepted %s", data)
		}
	}
}

func TestFreshDecodeIsAtomic(t *testing.T) {
	rating := 4.25
	book := core.Book{Title: "previous", Rating: &rating}

	for _, input := range []string{`{"title":"changed","rating":"bad"}`, " null ", `{} trailing`} {
		if err := ssr.UnmarshalFresh([]byte(input), &book); err == nil ||
			book.Title != "previous" || book.Rating != &rating || rating != 4.25 {
			t.Fatalf("invalid input %s must leave the book unchanged: %+v, %v", input, book, err)
		}
	}

	state := core.ReadingList{Books: []core.Book{book}}
	for _, input := range []string{`{"books":[{}, null]}`, `{"books":[{"id":123}]}`, " null ", `{} trailing`} {
		if err := ssr.UnmarshalFresh([]byte(input), &state); err == nil ||
			len(state.Books) != 1 || state.Books[0] != book {
			t.Fatalf("invalid input %s must leave the list unchanged: %+v, %v", input, state, err)
		}
	}
	if err := ssr.UnmarshalFresh([]byte(`{"books":[{}]}`), &state); err != nil ||
		len(state.Books) != 1 || state.Books[0] != (core.Book{}) {
		t.Fatalf("reused list retained previous fields: %+v, %v", state, err)
	}
}

func TestArrayDefault(t *testing.T) {
	state := core.ReadingList{Books: []core.Book{{ID: "previous"}}}
	if err := ssr.UnmarshalFresh([]byte("{}"), &state); err != nil || state.Books == nil || len(state.Books) != 0 {
		t.Fatalf("missing books should default to an empty array: %+v, %v", state, err)
	}

	for _, item := range []core.ReadingList{state, {}} {
		data, err := json.Marshal(item)
		if err != nil || string(data) != `{"books":[]}` {
			t.Fatalf("expected an empty array, got %s, %v", data, err)
		}
	}
}

// Keep JSON costs separate from rendering. The fixture server pays these at startup.
func BenchmarkPublicStateJSON(b *testing.B) {
	data, err := os.ReadFile(testDir + "/fixtures/reading.json")
	if err != nil {
		b.Fatal(err)
	}
	b.Run("decode", func(b *testing.B) {
		b.ReportAllocs()
		for i := 0; i < b.N; i++ {
			var state core.ReadingList
			if err := ssr.UnmarshalFresh(data, &state); err != nil {
				b.Fatal(err)
			}
		}
	})

	var state core.ReadingList
	if err := ssr.UnmarshalFresh(data, &state); err != nil {
		b.Fatal(err)
	}
	b.Run("encode", func(b *testing.B) {
		b.ReportAllocs()
		for i := 0; i < b.N; i++ {
			if _, err := json.Marshal(state); err != nil {
				b.Fatal(err)
			}
		}
	})
}

var result string

func BenchmarkRender(b *testing.B) {
	reading := readList(b, testDir+"/fixtures/reading.json")
	large := core.ReadingList{Books: make([]core.Book, 1000)}
	for i := range large.Books {
		large.Books[i] = reading.Books[i%len(reading.Books)]
		large.Books[i].ID = strconv.Itoa(i)
	}

	for _, state := range []core.ReadingList{{}, reading, large} {
		b.Run(strconv.Itoa(len(state.Books)), func(b *testing.B) {
			b.ReportAllocs()
			ctx := b.Context()
			html, err := HTML(ctx, state)
			if err != nil {
				b.Fatal(err)
			}

			b.SetBytes(int64(len(html)))
			b.ResetTimer()

			for i := 0; i < b.N; i++ {
				result, err = HTML(ctx, state)
				if err != nil {
					b.Fatal(err)
				}
			}
		})
	}
}
