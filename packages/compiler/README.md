# @go-ssr/compiler

Compile the supported subset of shared `*.go.ts` modules to Go. Use `compile`
for a single file or `compileFiles` and `writeGenerated` for a package tree.
The compiler invokes the local Go toolchain and includes its Go linker.

See the [compiler documentation](https://github.com/madeofsun/go-ssr#compiling-shared-typescript-without-vue)
and [dashboard example](https://github.com/madeofsun/go-ssr/tree/main/apps/dashboard).
