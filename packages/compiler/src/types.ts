// The union tag describes the single absence state of a Go pointer.
// A record's base type is already a pointer, including for required props.
export const scalarTypes = ['string', 'bool', 'float64']
export const isLiteral = (type: string) => type === 'null' || type === 'undefined'

// A result carries a complete payload type, including its own absence tag.
// Keep that tag separate from optionality of the result itself.
const resultPrefix = 'result:'
export const isRoutineResult = (type: string) => type.startsWith(resultPrefix)
export const routineResult = (value: string) => resultPrefix + value
export const resultValue = (type: string) => type.slice(resultPrefix.length)

export const isOptional = (type: string) => !isRoutineResult(type) && type.includes('|')
export const baseType = (type: string) => type.split('|')[0]
export const allows = (type: string, variant: string) => type.split('|').includes(variant)
export const isArray = (type: string) => type.startsWith('[]') && !isOptional(type)
export const isRecord = (type: string) => type.startsWith('*')

// User record names cannot contain underscores.
const nativeRecordPrefix = '*Injection__Record'
export const nativeRecordType = (index: number) => nativeRecordPrefix + index
export const isNativeRecord = (type: string) => type.startsWith(nativeRecordPrefix)

export const field = (name: string) => {
  if (typeof name !== 'string' || !/^[a-zA-Z][a-zA-Z0-9]*$/.test(name)) throw new Error(`Invalid binding name: ${name}`)
  return name === 'id' ? 'ID' : name[0].toUpperCase() + name.slice(1)
}

export const union = (types: string[]): string => {
  // Absence belongs to the payload, never to the result wrapper.
  if (types.length && types.every(isRoutineResult)) {
    if (types.every(type => type === types[0])) return types[0]
    return routineResult(union(types.map(resultValue)))
  }

  const members = new Set(types.flatMap(t => t.split('|')).map(t => (t === 'int' ? 'float64' : t)))
  const bases = [...members].filter(t => !isLiteral(t))
  const [base] = bases
  if (bases.length !== 1 || !(scalarTypes.includes(base) || isArray(base) || isRecord(base))) {
    throw new Error('Expected one base type with optional undefined or object null')
  }

  if (members.has('null')) {
    if (!isRecord(base)) throw new Error('Only objects can be nullable. Use ? for an optional field')
    if (members.has('undefined')) throw new Error('Choose an optional object or a nullable object, not both')
    return base + '|null'
  }

  return members.has('undefined') ? base + '|undefined' : base
}

export const goType = (type: string): string => {
  if (isRoutineResult(type)) {
    const value = resultValue(type)
    return '*routine.Result[' + (value === 'void' ? 'struct{}' : goType(value)) + ']'
  }
  if (isLiteral(type)) throw new Error('Declare a base type for a null or undefined initializer')
  return isOptional(type) && !isRecord(type) ? '*' + baseType(type) : baseType(type)
}

export type TypedValue = {
  type: string
  code: string
}

export type ExpressionResult = TypedValue & {
  original?: TypedValue
  yes?: TypedValue[]
  no?: TypedValue[]
  branches?: string
  write?: string
}

// Match the wrappers before widening the payload. A failed result at any
// depth must keep its own error without evaluating the conversion inside it.
const widenResult = (value: TypedValue, type: string) => {
  let source = resultValue(value.type)
  let target = resultValue(type)
  let depth = 0
  while (isRoutineResult(source) && isRoutineResult(target)) {
    source = resultValue(source)
    target = resultValue(target)
    depth++
  }

  if (!isOptional(target) || baseType(target) !== source) return
  // Required and nullable records already share the same Go pointer type.
  if (isRecord(source)) return value.code
  if (depth === 0) return `routine.OptionalResult(${value.code})`

  let convert = `routine.OptionalResult[${goType(source)}]`
  for (let i = 0; i < depth; i++) convert = `routine.MapResult(${convert})`
  return `${convert}(${value.code})`
}

export const expect = (value: TypedValue & { original?: TypedValue }, type: string): string => {
  if (value.type === type) return value.code
  if (value.original?.type === type) return value.original.code
  if (type === 'float64' && value.type === 'int') return `float64(${value.code})`

  if (isRoutineResult(type) && isRoutineResult(value.type)) {
    const widened = widenResult(value, type)
    if (widened !== undefined) return widened
  }

  if (isOptional(type)) {
    if (isLiteral(value.type) && allows(type, value.type)) return `(${goType(type)})(nil)`
    if (value.type === baseType(type) && isRecord(type)) return value.code
    if (!isLiteral(value.type) && !isOptional(value.type)) {
      return `ssr.Some[${baseType(type)}](${expect(value, baseType(type))})`
    }
  }
  throw new Error(`Expected ${type}, got ${value.type} for ${value.code}`)
}

// Interpolating a record or collection would require Vue's object serializer.
export const optionalScalar = (type: string) => {
  if (!isOptional(type)) return false
  if (!scalarTypes.includes(baseType(type))) throw new Error(`Expected a scalar, got ${type}`)
  return true
}
