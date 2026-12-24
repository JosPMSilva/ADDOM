import path from 'node:path'
import { lazyRequire } from '../utils/lazy-require.mjs'

const getTypeScript = lazyRequire('typescript')
let warnedMissingTypeScript = false

function compactWhitespace(value = '', maxLen = 110) {
  const clean = String(value || '').replace(/\s+/g, ' ').trim()
  if (clean.length <= maxLen) return clean
  return `${clean.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`
}

function tsScriptKind(ts, ext) {
  if (ext === '.tsx') return ts.ScriptKind.TSX
  if (ext === '.ts' || ext === '.mts' || ext === '.cts') return ts.ScriptKind.TS
  if (ext === '.jsx') return ts.ScriptKind.JSX
  return ts.ScriptKind.JS
}

function hasTsModifier(ts, node, kind) {
  const modifiers = ts.canHaveModifiers?.(node) ? ts.getModifiers(node) : node?.modifiers
  return Array.isArray(modifiers) && modifiers.some(mod => mod.kind === kind)
}

function tsNodeLines(ts, sourceFile, node, sourceText) {
  const startPos = node.getStart(sourceFile, false)
  const endPos = Math.max(startPos, node.getEnd() - 1)
  const startLine = sourceFile.getLineAndCharacterOfPosition(startPos).line + 1
  const endLine = sourceFile.getLineAndCharacterOfPosition(endPos).line + 1
  let docStartLine = startLine
  const commentRanges = ts.getLeadingCommentRanges(sourceText, node.getFullStart())
  if (Array.isArray(commentRanges) && commentRanges.length > 0) {
    // Only attach comments that sit immediately above the node (allowing at most 1 blank line gap).
    let attachedStart = startLine
    for (let i = commentRanges.length - 1; i >= 0; i -= 1) {
      const range = commentRanges[i]
      const cStart = sourceFile.getLineAndCharacterOfPosition(range.pos).line + 1
      const cEnd = sourceFile.getLineAndCharacterOfPosition(Math.max(range.pos, range.end - 1)).line + 1
      if (attachedStart - cEnd <= 1) {
        attachedStart = cStart
      } else {
        break
      }
    }
    docStartLine = attachedStart
  }
  return { startLine, endLine, docStartLine }
}

function tsParamsSignature(sourceFile, node) {
  const params = Array.isArray(node.parameters)
    ? node.parameters.map(p => compactWhitespace(p.getText(sourceFile), 36)).join(', ')
    : ''
  const ret = node.type ? `: ${compactWhitespace(node.type.getText(sourceFile), 36)}` : ''
  return compactWhitespace(`(${params})${ret}`, 88)
}

function tsNameText(sourceFile, nameNode) {
  if (!nameNode) return ''
  if (typeof nameNode.text === 'string') return nameNode.text
  return compactWhitespace(nameNode.getText(sourceFile), 60)
}

function collectBindingIdentifiers(ts, nameNode, out = []) {
  if (!nameNode) return out
  if (ts.isIdentifier(nameNode)) {
    out.push(nameNode.text)
  } else if (ts.isObjectBindingPattern(nameNode) || ts.isArrayBindingPattern(nameNode)) {
    for (const elem of nameNode.elements) {
      if (ts.isBindingElement(elem)) collectBindingIdentifiers(ts, elem.name, out)
    }
  }
  return out
}

function collapseOverloadsAndAccessors(rawSymbols) {
  const result = []
  const indexByKey = new Map()
  for (const sym of rawSymbols) {
    const mergeable = sym.kind === 'function' || sym.kind === 'method' || sym.kind === 'property'
    const key = mergeable ? `${sym.depth}|${sym.qualifiedName}` : ''
    if (key && indexByKey.has(key)) {
      const prev = result[indexByKey.get(key)]
      // Merge consecutive/same-parent overload declarations or get/set accessor pairs into one span.
      prev.docStartLine = Math.min(prev.docStartLine || prev.startLine, sym.docStartLine || sym.startLine)
      prev.startLine = Math.min(prev.startLine, sym.startLine)
      prev.endLine = Math.max(prev.endLine, sym.endLine)
      if (sym.signature && sym.kind === prev.kind && sym.signature.length > prev.signature.length) {
        prev.signature = sym.signature
      }
      if (sym.exported) prev.exported = true
      continue
    }
    if (key) indexByKey.set(key, result.length)
    result.push(sym)
  }
  return result
}

export function extractJsTsSymbols(text, filePath) {
  let ts
  try {
    ts = getTypeScript()
  } catch (error) {
    if (!warnedMissingTypeScript) {
      warnedMissingTypeScript = true
      console.warn('[file-outline] typescript parser unavailable:', error?.message || error)
    }
    return []
  }

  const ext = path.extname(String(filePath || '')).toLowerCase()
  const sourceFile = ts.createSourceFile(filePath || 'file.ts', text, ts.ScriptTarget.Latest, true, tsScriptKind(ts, ext))
  const symbols = []

  const pushSym = (entry) => {
    if (!entry.name) return
    symbols.push(entry)
  }

  const visitClassLikeMembers = (members, parentName, parentExported, depth, { includeProperties = false } = {}) => {
    for (const member of members || []) {
      const span = tsNodeLines(ts, sourceFile, member, text)
      if (ts.isConstructorDeclaration(member)) {
        pushSym({
          name: 'constructor',
          qualifiedName: `${parentName}.constructor`,
          kind: 'method',
          exported: parentExported,
          ...span,
          signature: `constructor${tsParamsSignature(sourceFile, member)}`,
          depth,
        })
      } else if (ts.isMethodDeclaration(member) || ts.isMethodSignature(member)) {
        const name = tsNameText(sourceFile, member.name)
        const isAsync = hasTsModifier(ts, member, ts.SyntaxKind.AsyncKeyword)
        const isStatic = hasTsModifier(ts, member, ts.SyntaxKind.StaticKeyword)
        const prefix = [isStatic ? 'static' : '', isAsync ? 'async' : ''].filter(Boolean).join(' ')
        pushSym({
          name,
          qualifiedName: `${parentName}.${name}`,
          kind: 'method',
          exported: parentExported,
          ...span,
          signature: compactWhitespace(`${prefix ? `${prefix} ` : ''}${name}${tsParamsSignature(sourceFile, member)}`, 100),
          depth,
        })
      } else if (ts.isGetAccessorDeclaration(member) || ts.isSetAccessorDeclaration(member)) {
        const name = tsNameText(sourceFile, member.name)
        const tag = ts.isGetAccessorDeclaration(member) ? 'get' : 'set'
        pushSym({
          name,
          qualifiedName: `${parentName}.${name}`,
          kind: 'property',
          exported: parentExported,
          ...span,
          signature: `${tag} ${name}${tsParamsSignature(sourceFile, member)}`,
          depth,
        })
      } else if (ts.isPropertyDeclaration(member) && member.initializer && (ts.isArrowFunction(member.initializer) || ts.isFunctionExpression(member.initializer))) {
        const name = tsNameText(sourceFile, member.name)
        pushSym({
          name,
          qualifiedName: `${parentName}.${name}`,
          kind: 'method',
          exported: parentExported,
          ...span,
          signature: `${name}${tsParamsSignature(sourceFile, member.initializer)}`,
          depth,
        })
      } else if (includeProperties && ts.isPropertySignature(member)) {
        const name = tsNameText(sourceFile, member.name)
        const opt = member.questionToken ? '?' : ''
        const typeText = member.type ? `: ${compactWhitespace(member.type.getText(sourceFile), 48)}` : ''
        pushSym({
          name,
          qualifiedName: `${parentName}.${name}`,
          kind: 'property',
          exported: parentExported,
          ...span,
          signature: compactWhitespace(`${name}${opt}${typeText}`, 100),
          depth,
        })
      }
    }
  }

  const visitModuleBody = (modNode, qualified, depth) => {
    let body = modNode.body
    let curQualified = qualified
    // Handle dotted namespaces like `namespace A.B { ... }`.
    while (body && ts.isModuleDeclaration(body)) {
      const nestedName = tsNameText(sourceFile, body.name)
      curQualified = nestedName ? `${curQualified}.${nestedName}` : curQualified
      body = body.body
    }
    if (body && ts.isModuleBlock(body)) {
      for (const child of body.statements) visitStatement(child, depth + 1, curQualified)
    }
  }

  const visitStatement = (stmt, depth = 0, parentName = '') => {
    const exported = hasTsModifier(ts, stmt, ts.SyntaxKind.ExportKeyword)
    const isDefault = hasTsModifier(ts, stmt, ts.SyntaxKind.DefaultKeyword)
    const expPrefix = exported ? (isDefault ? 'export' + ' default ' : 'export' + ' ') : ''
    const span = tsNodeLines(ts, sourceFile, stmt, text)

    if (ts.isFunctionDeclaration(stmt)) {
      const rawName = tsNameText(sourceFile, stmt.name)
      const name = rawName || (isDefault ? 'default' : '')
      const isAsync = hasTsModifier(ts, stmt, ts.SyntaxKind.AsyncKeyword)
      const fnLabel = rawName ? `function ${rawName}` : 'function'
      pushSym({
        name,
        qualifiedName: parentName ? `${parentName}.${name}` : name,
        kind: 'function',
        exported,
        ...span,
        signature: compactWhitespace(`${expPrefix}${isAsync ? 'async ' : ''}${fnLabel}${tsParamsSignature(sourceFile, stmt)}`, 110),
        depth,
      })
      return
    }

    if (ts.isClassDeclaration(stmt)) {
      const rawName = tsNameText(sourceFile, stmt.name)
      const name = rawName || (isDefault ? 'default' : '')
      const heritage = stmt.heritageClauses?.map(c => compactWhitespace(c.getText(sourceFile), 50)).join(' ') || ''
      const qualified = parentName ? `${parentName}.${name}` : name
      const clsLabel = rawName ? `class ${rawName}` : 'class'
      pushSym({
        name,
        qualifiedName: qualified,
        kind: 'class',
        exported,
        ...span,
        signature: compactWhitespace(`${expPrefix}${clsLabel}${heritage ? ` ${heritage}` : ''}`, 110),
        depth,
      })
      if (name) visitClassLikeMembers(stmt.members, qualified, exported, depth + 1)
      return
    }

    if (ts.isInterfaceDeclaration(stmt)) {
      const name = tsNameText(sourceFile, stmt.name)
      const heritage = stmt.heritageClauses?.map(c => compactWhitespace(c.getText(sourceFile), 45)).join(' ') || ''
      const qualified = parentName ? `${parentName}.${name}` : name
      pushSym({
        name,
        qualifiedName: qualified,
        kind: 'interface',
        exported,
        ...span,
        signature: compactWhitespace(`${expPrefix}interface ${name}${heritage ? ` ${heritage}` : ''}`, 110),
        depth,
      })
      if (name) {
        visitClassLikeMembers(stmt.members, qualified, exported, depth + 1, {
          includeProperties: stmt.members.length <= 40,
        })
      }
      return
    }

    if (ts.isTypeAliasDeclaration(stmt)) {
      const name = tsNameText(sourceFile, stmt.name)
      const rhs = compactWhitespace(stmt.type.getText(sourceFile), 64)
      pushSym({
        name,
        qualifiedName: parentName ? `${parentName}.${name}` : name,
        kind: 'type',
        exported,
        ...span,
        signature: compactWhitespace(`${expPrefix}type ${name} = ${rhs}`, 110),
        depth,
      })
      return
    }

    if (ts.isEnumDeclaration(stmt)) {
      const name = tsNameText(sourceFile, stmt.name)
      pushSym({
        name,
        qualifiedName: parentName ? `${parentName}.${name}` : name,
        kind: 'enum',
        exported,
        ...span,
        signature: compactWhitespace(`${expPrefix}enum ${name} (${stmt.members.length} members)`, 110),
        depth,
      })
      return
    }

    if (ts.isModuleDeclaration(stmt)) {
      const name = tsNameText(sourceFile, stmt.name)
      const qualified = parentName ? `${parentName}.${name}` : name
      pushSym({
        name,
        qualifiedName: qualified,
        kind: 'namespace',
        exported,
        ...span,
        signature: compactWhitespace(`${expPrefix}namespace ${name}`, 100),
        depth,
      })
      visitModuleBody(stmt, qualified, depth)
      return
    }

    if (ts.isVariableStatement(stmt)) {
      const declFlags = stmt.declarationList.flags
      const kw = (declFlags & ts.NodeFlags.Const) ? 'const' : (declFlags & ts.NodeFlags.Let) ? 'let' : 'var'
      for (const decl of stmt.declarationList.declarations) {
        const declSpan = stmt.declarationList.declarations.length === 1 ? span : tsNodeLines(ts, sourceFile, decl, text)
        if (ts.isIdentifier(decl.name)) {
          const name = decl.name.text
          const init = decl.initializer
          const isFn = !!init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))
          const isClass = !!init && ts.isClassExpression(init)
          const kind = isFn ? 'function' : isClass ? 'class' : 'variable'
          const typeText = decl.type ? `: ${compactWhitespace(decl.type.getText(sourceFile), 40)}` : ''
          const sig = isFn
            ? `${expPrefix}${kw} ${name} = ${hasTsModifier(ts, init, ts.SyntaxKind.AsyncKeyword) ? 'async ' : ''}${tsParamsSignature(sourceFile, init)}`
            : `${expPrefix}${kw} ${name}${typeText}`
          const qualified = parentName ? `${parentName}.${name}` : name
          pushSym({
            name,
            qualifiedName: qualified,
            kind,
            exported,
            ...declSpan,
            signature: compactWhitespace(sig, 110),
            depth,
          })
          if (isClass) visitClassLikeMembers(init.members, qualified, exported, depth + 1)
          continue
        }
        // Handle destructured declarations (`export const { a, b } = ...`).
        for (const boundName of collectBindingIdentifiers(ts, decl.name)) {
          pushSym({
            name: boundName,
            qualifiedName: parentName ? `${parentName}.${boundName}` : boundName,
            kind: 'variable',
            exported,
            ...declSpan,
            signature: compactWhitespace(`${expPrefix}${kw} ${boundName}`, 110),
            depth,
          })
        }
      }
      return
    }

    // Handle CommonJS `module.exports.foo = ...` / `exports.foo = ...` assignments.
    if (ts.isExpressionStatement(stmt) && ts.isBinaryExpression(stmt.expression) && stmt.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const lhs = stmt.expression.left
      const rhs = stmt.expression.right
      if (ts.isPropertyAccessExpression(lhs)) {
        const objText = lhs.expression.getText(sourceFile).trim()
        if (objText === 'module.exports' || objText === 'exports') {
          const name = tsNameText(sourceFile, lhs.name)
          const isFn = ts.isArrowFunction(rhs) || ts.isFunctionExpression(rhs)
          pushSym({
            name,
            qualifiedName: parentName ? `${parentName}.${name}` : name,
            kind: isFn ? 'function' : 'export',
            exported: true,
            ...span,
            signature: compactWhitespace(`${objText}.${name}${isFn ? tsParamsSignature(sourceFile, rhs) : ''}`, 110),
            depth,
          })
          if (ts.isClassExpression(rhs)) visitClassLikeMembers(rhs.members, name, true, depth + 1)
          return
        }
      }
    }

    if (ts.isExportDeclaration(stmt)) {
      const raw = compactWhitespace(stmt.getText(sourceFile), 100)
      pushSym({
        name: raw.replace(/^export\s+/, '').slice(0, 48),
        qualifiedName: raw.replace(/^export\s+/, '').slice(0, 48),
        kind: 'export',
        exported: true,
        ...span,
        signature: raw,
        depth,
      })
      return
    }

    if (ts.isExportAssignment(stmt)) {
      const expr = compactWhitespace(stmt.expression.getText(sourceFile), 60)
      pushSym({
        name: 'default',
        qualifiedName: 'default',
        kind: 'export',
        exported: true,
        ...span,
        signature: `export default ${expr}`,
        depth,
      })
    }
  }

  for (const stmt of sourceFile.statements) visitStatement(stmt, 0, '')
  return collapseOverloadsAndAccessors(symbols)
}
