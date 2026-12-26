import { allows, baseType, goType, isArray, isOptional, isRecord } from './types.js'

export const isRecordDeclaration = <T extends { type: string }>(
  node: T,
): node is Extract<T, { type: 'TSTypeAliasDeclaration' | 'TSInterfaceDeclaration' }> => {
  return node.type === 'TSTypeAliasDeclaration' || node.type === 'TSInterfaceDeclaration'
}

export type RecordField = {
  field: string
  type: string
}

// The generated struct is the public JSON shape. Only optional properties get
// omitempty, so an explicit zero or empty list survives the round trip.
export const recordCode = (name: string, fields: Record<string, RecordField>, imports: Set<string>) => {
  const struct: string[] = []
  const arrays: string[] = []
  const checks: string[] = []
  const encode: string[] = []
  let scalarOnly = true

  for (const [key, { field, type }] of Object.entries(fields)) {
    const optional = allows(type, 'undefined')
    const tag = `\`json:"${key}${optional ? ',omitempty' : ''}"\``
    const base = baseType(type)
    struct.push(`${field} ${goType(type)} ${tag}`)
    if (isRecord(base) || isArray(base)) scalarOnly = false

    if (isArray(base)) {
      const element = base.slice(2)
      arrays.push(`${field} ssr.ArrayInput[${element}] ${tag}`)
      if (optional) {
        checks.push(`if in.${field} != nil { next.${field} = ssr.Some(${base}(in.${field})) }`)
        encode.push(`if v.${field} != nil && *v.${field} == nil { v.${field} = &${base}{} }`)
      } else {
        checks.push(`next.${field} = in.${field}`, `if next.${field} == nil { next.${field} = ${base}{} }`)
        encode.push(`if v.${field} == nil { v.${field} = ${base}{} }`)
      }
    } else if (isRecord(type) && !isOptional(type)) {
      const err = `fmt.Errorf("missing required object ${key}")`
      checks.push(`if next.${field} == nil { return ${err} }`)
      encode.push(`if v.${field} == nil { return nil, ${err} }`)
    }
  }

  const declaration = `type ${name} struct {
${struct.join('\n')}
}`
  // Leaf records use encoding/json directly, including inside large arrays.
  // Containers decode into fresh storage before publishing the new value.
  if (scalarOnly) return declaration
  imports.add('bytes')
  imports.add('encoding/json')
  imports.add('fmt')
  const decode = [
    `if bytes.Equal(bytes.TrimSpace(data), []byte("null")) { return fmt.Errorf("expected a ${name} object") }`,
    `type plain ${name}`,
    'var next plain',
  ]
  if (arrays.length) {
    decode.push(`in := struct {
*plain
${arrays.join('\n')}
}{plain: &next}`)
  }

  decode.push(
    `if err := json.Unmarshal(data, &${arrays.length ? 'in' : 'next'}); err != nil { return err }`,
    ...checks,
    `*v = ${name}(next)`,
    'return nil',
  )
  const marshal = encode.length
    ? `
func (v ${name}) MarshalJSON() ([]byte, error) {
${encode.join('\n')}
type plain ${name}
return json.Marshal(plain(v))
}`
    : ''

  return `${declaration}

func (v *${name}) UnmarshalJSON(data []byte) error {
return v.UnmarshalFreshJSON(data)
}

func (v *${name}) UnmarshalFreshJSON(data []byte) error {
${decode.join('\n')}
}
${marshal}`
}
