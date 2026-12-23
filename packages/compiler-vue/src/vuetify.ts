import { properties } from './attributes.js'

// Closed contract for the light-theme Vuetify 4.4.1 Go renderers.
// Never pass unrecognized component props through as HTML attributes.
export const variants = {
  VAvatar: [''],
  VBtn: ['text', 'flat'],
  VCard: ['flat'],
  VChip: ['flat'],
  VTable: [''],
}

export const vuetifyProps = (name, props, slots, attributes) => {
  const keys = slots.type === 'ObjectExpression' ? properties(slots).map(([key]) => key) : []
  if (!keys.includes('default') || keys.some(key => key !== 'default' && key !== '_')) {
    throw new Error(`${name} requires a default slot only`)
  }

  let variant = ''
  const pairs: [string, object][] = []
  if (!['NullLiteral', 'ObjectExpression'].includes(props.type)) {
    throw new Error(`${name} needs explicit props. Use a native HTML wrapper for inherited attributes`)
  }
  if (props.type !== 'NullLiteral') {
    for (const [key, value] of properties(props)) {
      if (key === 'variant' && value.type === 'StringLiteral') variant = value.value
      else if (key === 'class' || (key === 'aria-label' && name === 'VBtn')) pairs.push([key, value])
      else if (key !== 'key' && !(name === 'VBtn' && key === 'onClick')) {
        throw new Error(`Unsupported native ${name} prop: ${key}`)
      }
    }
  }

  if (!variants[name].includes(variant)) throw new Error(`Unsupported or missing native ${name} variant`)
  return { variant, attrs: attributes.local(pairs) }
}
