// Command gofiles links the compiler's per-source declarations into Go packages.
// It runs at build time only. Local Go names and string literals are left alone.
package main

import (
	"cmp"
	"encoding/json"
	"fmt"
	"go/ast"
	"go/format"
	"go/parser"
	"go/token"
	"log"
	"maps"
	"os"
	"path"
	"slices"
	"strings"
)

type request struct {
	Sources        map[string]string
	Names          map[string]string
	Imports        []string
	ImportPath     string
	PackageNames   map[string]string
	PackageAliases map[string]string
}

func main() {
	log.SetFlags(0)
	input, err := os.Open(os.Args[1])
	if err != nil {
		log.Fatal(err)
	}

	var req request
	if err := json.NewDecoder(input).Decode(&req); err != nil {
		log.Fatal(err)
	}
	input.Close()
	sources, err := link(req)
	if err != nil {
		log.Fatal(err)
	}
	if err := json.NewEncoder(os.Stdout).Encode(sources); err != nil {
		log.Fatal(err)
	}
}

func link(req request) (map[string]string, error) {
	paths := make(map[string]string)
	for _, pkg := range req.Imports {
		paths[cmp.Or(req.PackageNames[pkg], path.Base(pkg))] = pkg
	}
	for pkg, alias := range req.PackageAliases {
		paths[alias] = pkg
	}

	fset := token.NewFileSet()
	names := slices.Sorted(maps.Keys(req.Sources))
	files := make(map[string]*ast.File)
	owners := make(map[string]string)

	for _, name := range names {
		file, err := parser.ParseFile(fset, name, req.Sources[name], 0)
		if err != nil {
			return nil, err
		}

		files[name] = file
		for symbol := range file.Scope.Objects {
			if previous, exists := owners[symbol]; exists {
				return nil, fmt.Errorf("duplicate Go declaration %s in %s and %s", symbol, previous, name)
			}
			owners[symbol] = name
		}
	}

	// Within a directory, keep the same private identifiers as a single-file
	// build. Only declarations referenced across a directory need exporting.
	exports := req.Names
	if exports == nil {
		exports = make(map[string]string)
	}
	edges := make(map[string]map[string]bool)

	for _, name := range names {
		dir := path.Dir(name)
		if edges[dir] == nil {
			edges[dir] = make(map[string]bool)
		}

		for _, id := range files[name].Unresolved {
			owner, ok := owners[id.Name]
			if !ok || path.Dir(owner) == dir {
				continue
			}
			if req.ImportPath == "" {
				return nil, fmt.Errorf("%s requires a Go importPath for nested sources", name)
			}

			edges[dir][path.Dir(owner)] = true
			if !id.IsExported() {
				private := strings.TrimPrefix(id.Name, "_")
				public := strings.ToUpper(private[:1]) + private[1:]
				exports[id.Name] = public
			}
		}
	}

	// Two imports may resolve to the same spelling in different packages.
	// Check final names after promotions, within their destination directory.
	published := make(map[string]string)
	for _, name := range names {
		for _, symbol := range slices.Sorted(maps.Keys(files[name].Scope.Objects)) {
			final := cmp.Or(exports[symbol], symbol)
			key := path.Join(path.Dir(name), final)
			if previous, found := published[key]; found {
				return nil, fmt.Errorf("conflicting generated name %s in %s and %s", final, previous, name)
			}
			published[key] = name
		}
	}

	if err := checkCycles(req.ImportPath, edges); err != nil {
		return nil, err
	}

	for _, name := range names {
		file := files[name]
		imports := make(map[string]string)

		// Keep all offsets relative to the original input, including UTF-8 text.
		type edit struct {
			end  int
			text string
		}

		edits := make(map[int]edit)
		rename := func(id *ast.Ident, replacement string) {
			at := fset.Position(id.Pos()).Offset
			edits[at] = edit{fset.Position(id.End()).Offset, replacement}
		}

		if len(exports) > 0 {
			ast.Inspect(file, func(node ast.Node) bool {
				id, ok := node.(*ast.Ident)
				if !ok || id.Obj == nil || file.Scope.Lookup(id.Name) != id.Obj {
					return true
				}
				if public := exports[id.Name]; public != "" {
					rename(id, public)
				}
				return true
			})
		}

		aliases := make(map[string]string)
		for _, id := range file.Unresolved {
			if pkg, ok := paths[id.Name]; ok {
				alias := req.PackageAliases[pkg]
				imports[pkg] = alias
				if alias != "" && alias != id.Name {
					rename(id, alias)
				}
				continue
			}

			owner, ok := owners[id.Name]
			if !ok {
				continue
			}

			target := cmp.Or(exports[id.Name], id.Name)

			if dir := path.Dir(owner); dir != path.Dir(name) {
				if aliases[dir] == "" {
					aliases[dir] = fmt.Sprintf("view%d", len(aliases)+1)
				}
				imports[path.Join(req.ImportPath, dir)] = aliases[dir]
				target = aliases[dir] + "." + target
			}

			if target != id.Name {
				rename(id, target)
			}
		}

		var out strings.Builder
		src := req.Sources[name]
		start := fset.Position(file.Name.End()).Offset
		out.WriteString(src[:start])
		if len(imports) > 0 {
			out.WriteString("\n\nimport (\n")
			for _, pkg := range slices.Sorted(maps.Keys(imports)) {
				fmt.Fprintf(&out, "%s %q\n", imports[pkg], pkg)
			}
			out.WriteString(")")
		}

		for _, at := range slices.Sorted(maps.Keys(edits)) {
			out.WriteString(src[start:at])
			out.WriteString(edits[at].text)
			start = edits[at].end
		}

		out.WriteString(src[start:])
		result, err := format.Source([]byte(out.String()))
		if err != nil {
			return nil, fmt.Errorf("%s: %w", name, err)
		}

		req.Sources[name] = string(result)
	}

	return req.Sources, nil
}

func checkCycles(importPath string, edges map[string]map[string]bool) error {
	active := make(map[string]bool)
	var visit func(string) error
	visit = func(dir string) error {
		if active[dir] {
			return fmt.Errorf("Go import cycle at %s: move shared sources into a separate directory", path.Join(importPath, dir))
		}

		active[dir] = true
		for _, child := range slices.Sorted(maps.Keys(edges[dir])) {
			if err := visit(child); err != nil {
				return err
			}
		}

		delete(active, dir)
		delete(edges, dir)
		return nil
	}

	for _, dir := range slices.Sorted(maps.Keys(edges)) {
		if err := visit(dir); err != nil {
			return err
		}
	}
	return nil
}
