//go:build portfolio

package main

import (
	"encoding/json"
	"log"
	"net/http"

	renderer "vue-go-ssr/apps/dashboard/dist-go"
	assets "vue-go-ssr/apps/portfolio-service"
	portfolio "vue-go-ssr/apps/portfolio-service/src"
)

func service() (http.Handler, error) {
	var demo portfolio.Dataset
	if err := json.Unmarshal(assets.Dataset, &demo); err != nil {
		return nil, err
	}
	mux := http.NewServeMux()
	mux.HandleFunc(renderer.LoadPortfolioPath, func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			w.Header().Set("Allow", "GET")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		q := r.URL.Query()
		state, err := demo.Load(renderer.PortfolioQuery{Page: q.Get("page"), Range: q.Get("range")})
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		if err := json.NewEncoder(w).Encode(state); err != nil {
			log.Print(err)
		}
	})
	return mux, nil
}
