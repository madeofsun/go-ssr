// The union tag describes the single absence state of a Go pointer.
// A record's base type is already a pointer, including for required props.
export const scalarTypes = ['string', 'bool', 'float64']
export const isLiteral = (type: string) => type === 'null' || type === 'undefined'
export const isOptional = (type: string) => type.includes('|')
export const baseType = (type: string) => type.split('|')[0]
export const allows = (type: string, variant: string) => type.split('|').includes(variant)
export const isArray = (type: string) => type.startsWith('[]') && !isOptional(type)
export const isRecord = (type: string) => type.startsWith('*')

export const field = (name: string) => {
  if (typeof name !== 'string' || !/^[a-zA-Z][a-zA-Z0-9]*$/.test(name)) throw new Error(`Invalid binding name: ${name}`)
  return name === 'id' ? 'ID' : name[0].toUpperCase() + name.slice(1)
}

export const union = (types: string[]) => {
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

export const goType = (type: string) => {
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

export const expect = (value: TypedValue & { original?: TypedValue }, type: string): string => {
  if (value.type === type) return value.code
  if (value.original?.type === type) return value.original.code
  if (type === 'float64' && value.type === 'int') return `float64(${value.code})`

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
