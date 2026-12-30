# Shared TypeScript

[go-ssr](../../README.md) / [Documentation](../README.md) / [Compiler](../README.md#compiler)

Shared `*.go.ts` modules run in JavaScript and compile to Go. The compiler
supports a subset of TypeScript so both targets agree on values, branching and
formatting. See [module boundaries](../vue/components.md#module-boundaries) for where other code belongs.

## Generated Go safety contract

Every accepted shared TypeScript program must generate Go code that is free
of data races, preserves deterministic computation and respects structured
concurrency. If the compiler cannot establish these properties for a construct,
it must reject it with a diagnostic. This requirement covers all generated
code from `*.go.ts` and `*.go.vue`. Handwritten Go is outside its scope.

- Preserve lexical bindings, control flow and evaluation order for deterministic
  expressions, including nested callbacks that shadow a name.
- Keep mutable render state local to one request and one owner. Treat captured
  records, arrays and their aliases as read-only. Check every helper and call.
- Start concurrent work only through [explicit parallel groups](../data/loaders.md#parallel-loaders).
  Give each task a private result slot. Join every started task and its cleanup
  before reading results or reporting failure.
- Preserve enclosing cancellation and deadlines through callback cleanup.
  Elapsed time for pending work can differ across targets, and independent
  I/O can finish in different orders. The group's error must never reveal
  which unhandled failure occurred first.

For each new construct, test both targets, unsafe variants and cancellation
where applicable. Run `npm run test:loaders:race` to exercise generated loaders
under the Go race detector. These checks cover executed paths. The requirement
also applies to programs outside the test suite.

## Supported TypeScript

The following constraints apply to native code in `*.go.ts` and `*.go.vue`.
Regular TypeScript files and browser handlers can use JavaScript APIs and Vite tooling.

- Use `<script setup lang="ts">` with `defineProps<T>()`. The type can be an
  inline record, a local type alias or a named import. Declare types and helpers
  before use. The project registers each shared module explicitly.
- Define named records with non-generic object type aliases, for example
  `type Book = { title: string }`. The native compiler enforces
  mutation restrictions regardless of TypeScript's optional `readonly` annotations.
  Class declarations, class expressions and constructor calls are forbidden.
  Put behavior in separate functions.
- Declare events with `const emit = defineEmits<T>()` and call `emit(...)` in
  [browser handlers](../vue/client-only.md#browser-handlers-in-shared-components) or directly in the template.
- Supported values include strings, booleans, numbers, records, arrays of records or scalars
  and optional fields. Only records can be nullable. The compiler maps TypeScript numbers to Go
  `float64`. Keep large IDs as strings.
- Use `const`, `ref(initialValue)` and `computed(() => expression)`. Read refs with
  `.value` in setup. Template bindings unwrap automatically. Computed values
  are lazy and local to each component render.
- Local and shared functions take typed parameters. Use an expression body or a
  block with leading local declarations or assignments, an optional early return and
  a final return. Examples include
  string formatting, arithmetic, ternaries and the record filter in
  [visibleBooks](../../samples/playground/src/core/reading.go.ts). Filter predicates must be
  single-parameter expression arrows. Shared modules can export record types,
  pure functions, queries, [sequential loaders](../data/loaders.md#sequential-async-loaders),
  [parallel groups](../data/loaders.md#parallel-loaders) and [deadlines and delays](../data/loaders.md#deadlines-and-delays).
  Transitive imports are unsupported.
- Native expressions support a small selection of standard JS operations, including
  string and array `.length` and record-array `.filter()`. Calls such as
  `.toUpperCase()`, `.toFixed()` and `Date.now()` fail native compilation.
  Use the paired helpers below for formatting.
- Destructure records and arrays in setup, shared helpers and loaders. Defaults
  run when a field is `undefined`. A later assignment to a fallback variable
  or a computed key leaves an earlier destructured value unchanged.
  For `const { label, ...attrs } = props`, pass `attrs` to a typed helper or
  forward the remaining fields with `v-bind="attrs"`. Object rest requires
  the compiler to know which fields remain, so it cannot accompany a
  runtime-selected key.
- Rebind initialized local `let` variables with `=`, including object and array
  patterns. A swap such as `[a, b] = [b, a]` evaluates both inputs before
  writing either variable. Parallel tasks may read an outer variable but
  only rebind their own locals. Return updates and apply them after the join.
  Object and array properties remain read-only.
- General mutation and arbitrary library calls fail compilation. For top-level
  `await`, follow the [async setup rules](../vue/async-setup.md#async-component-setup).
  An [immediate watcher](../vue/components.md#lazy-computed-values-and-immediate-watchers) may initialize an empty ref.
  Run `npm run typecheck:playground` for Vue's full type checks and `npm run test:compiler`
  for [executable setup tests and rejection cases](../../packages/compiler-vue/tests/setup.test.ts).

## Object, array and prop spread

```ts
const renamed = { ...book, title: 'Revised' }
const visible = [...books, renamed]
```

Objects use shallow Go struct copies. Record literals can also combine
known fields from multiple inputs. Use an explicit type annotation
when constructing a specific named model. A spread source must be present.
Guard an optional array first or use `[...(books ?? [])]`.

- A later optional field cannot overwrite an existing key through object
  spread. Go pointers cannot distinguish a missing key from an explicit
  `undefined`. Choose the fallback yourself, for example
  `{ ...defaults, rating: book.rating ?? defaults.rating }`.
- Arrays need a single scalar or record element type. Spread allocates new
  backing storage and preserves source order. Record elements are immutable
  values in Go. Object identity comparisons, sparse arrays, arbitrary
  iterables and function argument spread are unsupported. Array patterns
  can skip items or collect the remainder with `[first, , ...others]`.
- Use `<Row v-bind="row" :title="title" />` to expand a typed record.
  Declared props go to the child. Other supported attributes follow Vue
  fallthrough rules, including class and style merging. Later explicit
  bindings override earlier props. Guard optional records before binding them.
- Native code expands named fields in declaration order. TypeScript index
  signatures such as `[key: string]: unknown` cause a compilation error even
  when the record also declares named fields. Project dynamic input onto
  a record with explicit fields before rendering.

## Recursive records

Shared modules and component setup can declare a record that refers to
itself. Two records in the same file can also refer to each other. Declare
the records before the helpers that use them.

```ts
export type Category = {
  label: string
  children: Category[]
}

export function hasChildren(category: Category) {
  return category.children.length > 0
}
```

End each branch with an empty array. For a linked list, use an optional
field like `next?: Entry` or a nullable one like `next: Entry | null`.
The generated Go fields are `[]Category` and `*Entry`, respectively.
The [same types work with paired plugins](../platform/plugin-runtime.md#setup-order-and-services).

Keep values finite and acyclic so they can be serialized for hydration.
Recursive component rendering remains unsupported.

## Missing fields and null

Use a required field for a value that always exists in the normalized model.
Use `?` when absence has meaning. A Go nil pointer represents one absence state
per declaration. The JSON tag determines whether the key disappears or carries
an explicit null.

| Shared declaration | Generated Go | Missing JSON input | JSON output for absence |
| --- | --- | --- | --- |
| `rating: number` | `float64` | Zero | `"rating": 0` |
| `rating?: number` | `*float64` | Undefined | Key omitted |
| `category: Category` | `*Category` | Error | Required object |
| `category?: Category` | `*Category` | Undefined | Key omitted |
| `category: Category \| null` | `*Category` | Null | `"category": null` |
| `books: Book[]` | `[]Book` | Empty list | `"books": []` |
| `books?: Book[]` | `*[]Book` | Undefined | Key omitted |

Incoming scalar null follows the same rules as a missing scalar. Required
strings and booleans default to `""` and `false`. Optional scalars and optional
objects normalize incoming null to absence. Explicit zero, false, empty strings
and empty arrays all survive serialization. Use `| undefined` for the same
absence representation as `?` at the JSON boundary. The compiler rejects
nullable scalars, nullable arrays, and combining `?` with `| null`.
Array elements cannot be null. A present pointer to a nil slice serializes as
an empty list.

```vue
<p>{{ category?.name ?? 'Uncategorized' }}</p>
<p>{{ books === undefined ? 'Loading' : 'Loaded' }}</p>
<li v-for="book in books ?? []" :key="book.id">{{ book.title }}</li>
```

Simple `?.` field reads and optional lengths are supported. An absent list
renders zero iterations in `v-for`. Use `??` for a lazy fallback. An absent
scalar interpolates as empty text, omits an ordinary bound attribute and
becomes the word `undefined` in a JavaScript template string. Vue casts
absent Boolean component props to false. Nested record fields retain their
missing state.

Native rendering accepts typed Go models directly. JSON conversion occurs at
input and hydration boundaries. The [generated structs](../../samples/playground/.go-ssr/go/core/reading.ts.go)
use ordinary typed fields and JSON tags. Use [`ssr.UnmarshalFresh`](../../packages/runtime/go/ssr/record.go)
when decoding a new payload into a record, especially when reusing a destination.

```go
var book core.Book
if err := ssr.UnmarshalFresh(data, &book); err != nil {
    return err
}
```

Decoding starts from zero and replaces the destination only on success.
Scalar-only records use Go's standard decoder. Calling `json.Unmarshal`
directly on a reused scalar record can retain fields from the previous payload.
Containers keep specialized handling for arrays and required objects.
All declared hydration fields are public. The
[Node preview](../../samples/playground/platform/entry-server.ts) selects and normalizes the
same reading-list fields explicitly. Keep it in sync when the model changes.

## Control-flow narrowing

Guard an optional scalar explicitly so zero, false and empty strings remain
valid values. Optional objects, nullable objects and optional arrays can be
tested directly. An empty array passes the presence check.

```vue
<small v-if="book.rating !== undefined">{{ formatFixed(book.rating, 1) }}</small>
<p v-if="category">{{ category.name }}</p>
<p v-if="books && books.length > 0">{{ books.length }} results</p>
```

The compiler tracks the tested binding through `v-if`, `v-else-if`, `v-else`,
ternaries, early returns, negation and short-circuit conditions. A guarded
read compiles to a Go pointer check and, for scalars and arrays, a dereference.
Use `===` or `!==` with the field's declared absence value. Outside a condition,
`&&` and `||` require boolean operands because JS returns one of the operands.

```ts
const ratingLabel = (book: Book): string => {
  const hasRating = book.rating !== undefined
  if (!hasRating) return 'Unrated'
  return formatFixed(book.rating, 1)
}
```

In TypeScript, prefer an inferred `const` guard on a stable value such as a
parameter or a readonly field. In the template write the test directly.
The installed `vue-tsc` can lose the connection between a setup boolean
and its source field across the template boundary. A call may return a
different value on the next invocation, so assign it to a local `const`
before testing and using it. Non-null assertions and render-time mutations
are rejected.

`v-show` renders its children even when hidden. Use `v-if="category"` to
guard `category.name`, or use `category?.name` inside a hidden element.

## Deterministic formatting

Import named helpers from `@go-ssr/runtime/format` in setup or a registered
shared module. These [JavaScript functions](../../packages/runtime/src/format.ts) have
[native Go implementations](../../packages/runtime/go/ssr/format.go) and [cross-runtime tests](../../packages/compiler-vue/tests/format.test.ts).

| Call | Contract |
| --- | --- |
| `formatNumber(n)` | JavaScript number spelling, including exponent thresholds and zero for negative zero |
| `formatFixed(n, digits)` | JavaScript `toFixed` rounding for 0–6 integral decimal places. Invalid precision yields an empty string |
| `formatUTC(epochMillis)` | ISO UTC timestamp with milliseconds, for integral Unix milliseconds in years 0001–9999. Invalid input yields an empty string |

Supply time and random data through the public state. Native expressions cannot call
the system clock, random generators or locale-dependent formatters. See the
rating in [BookRow.go.vue](../../samples/playground/src/components/BookRow.go.vue) for a live example.
