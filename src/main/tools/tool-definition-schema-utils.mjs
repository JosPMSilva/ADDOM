function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function schemaAllowsNull(schema) {
  if (!isPlainObject(schema)) return false
  const type = Array.isArray(schema.type) ? schema.type : [schema.type].filter(Boolean)
  if (type.includes('null')) return true
  for (const keyword of ['anyOf', 'oneOf']) {
    if (Array.isArray(schema[keyword]) && schema[keyword].some((entry) => schemaAllowsNull(entry))) {
      return true
    }
  }
  return false
}

function makeSchemaNullable(schema) {
  if (!isPlainObject(schema) || schemaAllowsNull(schema)) return schema

  const next = { ...schema }
  if (typeof next.type === 'string') {
    next.type = [next.type, 'null']
    if (Array.isArray(next.enum) && !next.enum.includes(null)) next.enum = [...next.enum, null]
    return next
  }
  if (Array.isArray(next.type)) {
    next.type = next.type.includes('null') ? next.type : [...next.type, 'null']
    if (Array.isArray(next.enum) && !next.enum.includes(null)) next.enum = [...next.enum, null]
    return next
  }
  if (Array.isArray(next.enum) && !next.enum.includes(null)) {
    next.enum = [...next.enum, null]
    return next
  }
  return {
    anyOf: [next, { type: 'null' }],
  }
}

function expandRequiredOnlyObjectBranch(schema, branch, { requireAllProperties = true } = {}) {
  if (!isPlainObject(schema) || !isPlainObject(branch)) return branch
  if (!Array.isArray(branch.required) || branch.required.length === 0) return branch
  if (Object.prototype.hasOwnProperty.call(branch, 'type') || isPlainObject(branch.properties)) return branch

  const type = Array.isArray(schema.type) ? schema.type : [schema.type].filter(Boolean)
  const isObjectSchema = type.includes('object') || isPlainObject(schema.properties)
  if (!isObjectSchema || !isPlainObject(schema.properties)) return branch

  const parentRequired = new Set(Array.isArray(schema.required) ? schema.required : [])
  const branchRequired = new Set(
    branch.required.filter((propertyName) => (
      Object.prototype.hasOwnProperty.call(schema.properties, propertyName)
    )),
  )
  if (branchRequired.size === 0) return branch

  const properties = Object.fromEntries(
    Object.entries(schema.properties).map(([propertyName, propertySchema]) => [
      propertyName,
      parentRequired.has(propertyName) || branchRequired.has(propertyName)
        ? propertySchema
        : makeSchemaNullable(propertySchema),
    ]),
  )

  return {
    ...branch,
    type: 'object',
    properties,
    required: requireAllProperties ? Object.keys(properties) : [...new Set([...parentRequired, ...branchRequired])],
    additionalProperties: false,
  }
}

function isRequiredOnlyBranch(branch) {
  return isPlainObject(branch) && Object.keys(branch).length === 1 && Array.isArray(branch.required)
}

// An alternative made only of required lists ("give context or paths") would reach providers as
// a full copy of the object per branch. Models read the choice from the field descriptions, and
// ADDOM's input validator still enforces it on the source schema before a call runs.
export function stripRequiredOnlyAlternatives(schema) {
  if (!isPlainObject(schema)) return schema

  const next = { ...schema }
  if (isPlainObject(next.properties)) {
    next.properties = Object.fromEntries(
      Object.entries(next.properties).map(([key, value]) => [key, stripRequiredOnlyAlternatives(value)]),
    )
  }
  if (next.items) {
    next.items = Array.isArray(next.items)
      ? next.items.map((value) => stripRequiredOnlyAlternatives(value))
      : stripRequiredOnlyAlternatives(next.items)
  }
  if (Array.isArray(next.prefixItems)) {
    next.prefixItems = next.prefixItems.map((value) => stripRequiredOnlyAlternatives(value))
  }
  for (const keyword of ['anyOf', 'oneOf']) {
    if (Array.isArray(next[keyword]) && next[keyword].length > 0 && next[keyword].every(isRequiredOnlyBranch)) {
      delete next[keyword]
    }
  }
  return next
}

export function sealObjectSchema(schema, options = {}) {
  if (!isPlainObject(schema)) return schema

  const next = { ...schema }
  const type = Array.isArray(next.type) ? next.type : [next.type].filter(Boolean)
  const isObjectSchema = type.includes('object') || (!next.type && next.properties && typeof next.properties === 'object')

  if (next.properties && typeof next.properties === 'object' && !Array.isArray(next.properties)) {
    next.properties = Object.fromEntries(
      Object.entries(next.properties).map(([key, value]) => [key, sealObjectSchema(value, options)]),
    )
  }

  if (next.items) {
    next.items = Array.isArray(next.items)
      ? next.items.map((value) => sealObjectSchema(value, options))
      : sealObjectSchema(next.items, options)
  }

  if (Array.isArray(next.prefixItems)) {
    next.prefixItems = next.prefixItems.map((value) => sealObjectSchema(value, options))
  }

  for (const keyword of ['anyOf', 'allOf', 'oneOf']) {
    if (Array.isArray(next[keyword])) {
      next[keyword] = next[keyword]
        .map((value) => expandRequiredOnlyObjectBranch(next, value, options))
        .map((value) => sealObjectSchema(value, options))
    }
  }

  if (next.not) next.not = sealObjectSchema(next.not, options)

  if (isObjectSchema) {
    if (!Object.prototype.hasOwnProperty.call(next, 'additionalProperties')) {
      next.additionalProperties = false
    }
    if (next.properties && typeof next.properties === 'object' && !Array.isArray(next.properties)) {
      const propertyKeys = Object.keys(next.properties)
      const requiredSet = new Set(Array.isArray(next.required) ? next.required : [])
      next.properties = Object.fromEntries(
        Object.entries(next.properties).map(([key, value]) => [
          key,
          requiredSet.has(key) ? value : makeSchemaNullable(value),
        ]),
      )
      next.required = options.requireAllProperties === false ? [...requiredSet] : propertyKeys
    }
  }

  return next
}
