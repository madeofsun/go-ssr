// The same executable runs as the native server or as a separate HTTP client.
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"runtime"
	"slices"
	"time"

	core "github.com/madeofsun/go-ssr/samples/playground/.go-ssr/go/core"
	"github.com/madeofsun/go-ssr/samples/playground/platform/render"
)

type page struct {
	State core.ReadingList
	Head  string
	Tail  string
}

func serve() error {
	var pages map[string]page
	if err := json.NewDecoder(os.Stdin).Decode(&pages); err != nil {
		return err
	}

	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	fmt.Println(listener.Addr().(*net.TCPAddr).Port)
	return http.Serve(listener, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p, ok := pages[r.URL.Path]
		if !ok {
			http.NotFound(w, r)
			return
		}

		html, err := render.HTML(r.Context(), p.State)
		if err != nil {
			http.Error(w, "render failed", http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		fmt.Fprint(w, p.Head, html, p.Tail)
	}))
}

// Each worker keeps one HTTP/1.1 request in flight and consumes the entire body.
func worker(url string, size int64, start, end time.Time, results chan<- []time.Duration) {
	transport := &http.Transport{DisableCompression: true}
	defer transport.CloseIdleConnections()

	client := http.Client{
		Transport:     transport,
		Timeout:       10 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}

	var samples []time.Duration
	for {
		sent := time.Now()
		if !sent.Before(end) {
			break
		}

		res, err := client.Get(url)
		if err != nil {
			log.Fatal(err)
		}

		n, err := io.Copy(io.Discard, res.Body)
		res.Body.Close()
		if err != nil || res.StatusCode != http.StatusOK || n != size {
			log.Fatalf("unexpected response: HTTP %d, %d bytes (expected %d), error %v", res.StatusCode, n, size, err)
		}
		if !sent.Before(start) {
			samples = append(samples, time.Since(sent))
		}
	}
	results <- samples
}

func main() {
	port := flag.Int("port", 0, "local benchmark port (zero starts the server)")
	path := flag.String("path", "/", "request path on the local server")
	size := flag.Int64("bytes", 0, "expected body size")
	concurrency := flag.Int("c", 1, "concurrent requests")
	duration := flag.Duration("duration", 3*time.Second, "measurement window")
	flag.Parse()
	if runtime.GOMAXPROCS(0) > 4 {
		runtime.GOMAXPROCS(4)
	}
	if *port == 0 {
		log.Fatal(serve())
	}
	if *duration <= 0 || *concurrency <= 0 || *size <= 0 {
		log.Fatal("duration, concurrency and expected bytes must be positive")
	}
	if len(*path) == 0 || (*path)[0] != '/' {
		log.Fatal("request path must begin with /")
	}

	url := fmt.Sprintf("http://127.0.0.1:%d%s", *port, *path)
	results := make(chan []time.Duration, *concurrency)
	start := time.Now().Add(time.Second)
	end := start.Add(*duration)
	for i := 0; i < *concurrency; i++ {
		go worker(url, *size, start, end, results)
	}

	var samples []time.Duration
	for i := 0; i < *concurrency; i++ {
		samples = append(samples, <-results...)
	}
	if len(samples) == 0 {
		log.Fatal("no samples")
	}

	slices.Sort(samples)
	percentileMs := func(p int) float64 {
		return float64(samples[(len(samples)*p-1)/100]) / float64(time.Millisecond)
	}
	json.NewEncoder(os.Stdout).Encode(map[string]any{
		"requests": len(samples),
		"rps":      float64(len(samples)) / duration.Seconds(),
		"p50":      percentileMs(50),
		"p95":      percentileMs(95),
		"p99":      percentileMs(99),
	})
}
