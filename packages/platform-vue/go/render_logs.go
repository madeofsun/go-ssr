package platform

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
)

// Logger accepts structured access records. A *slog.Logger implements it.
type Logger interface {
	LogAttrs(context.Context, slog.Level, string, ...slog.Attr)
}

// Tracer starts one operation per page request. Its context reaches route
// middleware, data requests and rendering. The handler calls end on exit.
type Tracer interface {
	Start(ctx context.Context, operation string) (span context.Context, end func())
}

func (app clientBuild) pageHandler(
	operation string,
	logger Logger,
	tracer Tracer,
	handle func(http.ResponseWriter, *http.Request, *Page),
) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if tracer != nil {
			ctx, end := tracer.Start(r.Context(), operation)
			defer end()
			r = r.WithContext(ctx)
		}

		var access *accessLog
		if app.dev || logger != nil {
			access = &accessLog{start: time.Now()}
			r = r.WithContext(access.trace.WithContext(r.Context()))
			defer func() {
				record := access.summary(r)
				if logger != nil {
					logger.LogAttrs(r.Context(), slog.LevelInfo, operation, slog.Any("request", record))
				}
				if app.dev {
					record.write()
				}
			}()
		}

		handle(w, r, &Page{shell: app.shell, w: w, r: r, access: access, Status: http.StatusOK})
	})
}

type accessLog struct {
	start                  time.Time
	renderStart, renderEnd time.Time
	trace                  data.Trace
}

// The requests are sorted by start time. Advance the window past each
// covered interval so two parallel queries never charge the same time twice.
func networkTime(requests []data.Request, from, until time.Time) time.Duration {
	var elapsed time.Duration
	for _, req := range requests {
		if !req.Start.Before(until) {
			break
		}
		if req.Start.After(from) {
			from = req.Start
		}
		if req.End.After(until) {
			return elapsed + until.Sub(from)
		}
		if req.End.After(from) {
			elapsed += req.End.Sub(from)
			from = req.End
		}
	}

	return elapsed
}

type upstreamLog struct {
	Path   string `json:"path"`
	Status int    `json:"status"`
	Time   string `json:"time"`
}

type requestLog struct {
	Method       string        `json:"method"`
	Path         string        `json:"path"`
	Total        string        `json:"total"`
	Render       string        `json:"render"`
	Housekeeping string        `json:"housekeeping"`
	Network      string        `json:"network"`
	Requests     []upstreamLog `json:"requests"`
}

func (a *accessLog) summary(r *http.Request) requestLog {
	end := time.Now()
	total := end.Sub(a.start)
	requests := a.trace.Requests()
	network := networkTime(requests, a.start, end)
	var render time.Duration
	renderTime := "-"
	if !a.renderEnd.IsZero() {
		wait := networkTime(requests, a.renderStart, a.renderEnd)
		render = a.renderEnd.Sub(a.renderStart) - wait
		renderTime = render.String()
	}

	summary := requestLog{
		Method:       r.Method,
		Path:         r.URL.EscapedPath(),
		Total:        total.String(),
		Render:       renderTime,
		Network:      network.String(),
		Housekeeping: (total - render - network).String(),
		Requests:     make([]upstreamLog, len(requests)),
	}

	for i, req := range requests {
		summary.Requests[i] = upstreamLog{req.Path, req.Status, req.End.Sub(req.Start).String()}
	}
	return summary
}

func (r requestLog) write() {
	// Keep the entire trace on one line for Vite to format in the parent terminal.
	record, err := json.Marshal(r)
	if err == nil {
		fmt.Printf("[go-ssr:access] %s\n", record)
	}
}
