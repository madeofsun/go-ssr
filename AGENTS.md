# Code style

- Use blank lines to separate logical steps. Keep related statements together, especially a call and its error check.
- Choose names that describe what a value means or what a function does. Include units when a number could be ambiguous. Short names are fine for familiar, local roles such as a loop index or a Go error.
- Keep the main path easy to follow. Handle invalid inputs and early exits first. Use braces for multiline branches and give each branch of an if/else chain the same shape.
- Give complex conditions and intermediate results meaningful names. Prefer explicit branches over nested ternaries.
- In TypeScript, write object types with two or more members across multiple lines. Put each member on its own line, starting on the line after `{`, and put `}` on its own line. This applies to type aliases, nested types, and Vue `defineProps` and `defineEmits`. Single-member types can stay on one line.
- Give a parameter or return type a name when expanding it inline would bury the function signature.
- Keep functions focused on one task. Extract a helper when it names a distinct step or keeps repeated logic consistent. Keep it close to its callers.
- Write comments to explain a constraint, a surprising choice, or why order matters. Remove comments that only repeat the code.
- In tests, name the behavior under test and separate setup, action, and assertions when they span several lines.
- Follow the surrounding conventions and use `gofmt` for Go and `oxfmt` for TypeScript, JavaScript, Vue, and CSS. Edit the source of generated files and leave generated output to its generator.
- Do not add custom lint rules. Use built-in rules and formatter options. When the tools cannot enforce a convention, document it here and check it during review.
