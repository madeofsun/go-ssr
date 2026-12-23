//go:build playground

package main

import (
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"

	"vue-go-ssr/go/data"
)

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

func (a *accessLog) write(r *http.Request) {
	end := time.Now()
	requests := a.trace.Requests()
	network := networkTime(requests, a.start, end)
	render := "-"
	if !a.renderStart.IsZero() {
		wait := networkTime(requests, a.renderStart, a.renderEnd)
		render = (a.renderEnd.Sub(a.renderStart) - wait).String()
	}

	// Write the whole trace at once so concurrent requests stay grouped.
	var trace strings.Builder
	fmt.Fprintf(&trace, "[Go] %s %s total=%s render=%s network=%s requests=%d",
		r.Method, r.URL.EscapedPath(), end.Sub(a.start), render, network, len(requests))
	for i, req := range requests {
		branch := "├─"
		if i == len(requests)-1 {
			branch = "└─"
		}
		fmt.Fprintf(&trace, "\n  %s GET %s status=%d time=%s", branch, req.Path, req.Status, req.End.Sub(req.Start))
	}
	log.Print(trace.String())
}
