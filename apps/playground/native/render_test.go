package native

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

const testDir = "../../../tests"

func readList(t testing.TB, filename string) ReadingList {
	t.Helper()
	data, err := os.ReadFile(filename)
	if err != nil {
		t.Fatal(err)
	}
	var state ReadingList
	if err := json.Unmarshal(data, &state); err != nil {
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
			if got := Render(readList(t, file)); got != string(want) {
				t.Errorf("Go:  %s\nVue: %s", got, want)
			}
		})
	}
}

var result string

func BenchmarkRender(b *testing.B) {
	reading := readList(b, testDir+"/fixtures/reading.json")
	large := ReadingList{Books: make([]Book, 1000)}
	for i := range large.Books {
		large.Books[i] = reading.Books[i%len(reading.Books)]
		large.Books[i].ID = strconv.Itoa(i)
	}
	for _, state := range []ReadingList{{}, reading, large} {
		b.Run(strconv.Itoa(len(state.Books)), func(b *testing.B) {
			b.ReportAllocs()
			b.SetBytes(int64(len(Render(state))))
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				result = Render(state)
			}
		})
	}
}
