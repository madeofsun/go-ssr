export { bindPattern, normalizePatternInitializers } from './patterns.js'
export { applicationError, errorModule, importError } from './app-error.js'
// Building blocks for framework compilers. Applications use the package root.
export { diagnose, failure } from './diagnostics.js'
export { callArguments, condition, display, expression, resultBody } from './expressions.js'
export { branch, member } from './flow.js'
export {
  check,
  constant,
  functionResult,
  importFormats,
  initializer,
  pureFunction,
  readRecord,
  record,
  script,
  typeOf,
} from './functions.js'
export { goPackages } from './go-imports.js'
export {
  compilerOptions,
  goSignature,
  importIntegration,
  integrationRegistry,
  nativeValue,
  nativeSignature,
  type IntegratedComponent,
  type IntegrationRegistry,
  type NativeValue,
  type NativeSignature,
} from './integrations.js'
export { compileBody, requireNode, type AsyncBinding } from './loaders.js'
export { asyncModule, compileModule, dataModule, formatModule } from './modules.js'
export { createCompiler, validateSourcePath } from './output.js'
export { isRecordDeclaration, recordCode } from './records.js'
export { checkSharedOperation } from './safety.js'
export {
  convertRecords,
  recordFields,
  sourceFile,
  type ModelTable,
  type RecordFields,
  type SourceFile,
} from './spread.js'
export {
  allows,
  baseType,
  expect,
  field,
  goType,
  isArray,
  isLiteral,
  isNativeRecord,
  isOptional,
  isRoutineResult,
  optionalScalar,
  union,
} from './types.js'
export { fieldScope, moduleSymbols, type ModuleSymbols } from './symbols.js'
export { localWrite } from './locals.js'
