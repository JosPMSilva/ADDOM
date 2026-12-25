import React from 'react'
import AnswerImage from './AnswerImage.jsx'
import FinalAnswerTable from './FinalAnswerTable.jsx'
import Icon from '../../ui/Icon.jsx'
import FencedCodeBlock from '../FencedCodeBlock.jsx'
import MarkdownAlertBlock from '../../markdown/MarkdownAlertBlock.jsx'
import { markdownAlertTypeOf } from '../../markdown/remark-github-alerts.mjs'
import ProjectFileReferenceLink from '../ProjectFileReferenceLink.jsx'
import { tokenizeProjectFileReferences } from '../evidence-file-navigation.mjs'
import { resolveGeneratedArtifactImage } from './generated-artifact-image.mjs'
import GeneratedArtifactImage from './GeneratedArtifactImage.jsx'
import { createPlanAnnotationBlockId } from '../document-companion-plan-annotation.mjs'
import { FinalAnswerMarkdownOptionsContext } from './final-answer-markdown-options-context.mjs'
import PlanRemovedText from './PlanRemovedText.jsx'

// A cell holding a long path or code span gets room before the table starts scrolling.
function hastText(node) {
  return node?.type === 'text' ? node.value : (node?.children || []).map(hastText).join('')
}

function hasLongCode(node) {
  if (node?.tagName === 'code') return hastText(node).length >= 20
  return Boolean(node?.children?.some(hasLongCode))
}

function cellAlignment(style) {
  const textAlign = style?.textAlign
  if (!['left', 'center', 'right'].includes(textAlign)) return undefined
  return { textAlign, fontVariantNumeric: textAlign === 'right' ? 'tabular-nums' : undefined }
}

function nodeText(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(nodeText).join('')
  // A removed passage of a revised plan shows in the text but is not part of it.
  if (React.isValidElement(node)) return node.props?.['data-plan-removed'] ? '' : nodeText(node.props?.children)
  return ''
}

// Inline code inside a link is the link's text: it must not become a second, nested file link.
const InsideLinkContext = React.createContext(false)

function codeLanguage(children) {
  const codeElement = React.Children.toArray(children).find((child) => React.isValidElement(child))
  const className = String(codeElement?.props?.className || '')
  return String(className.match(/language-([a-z0-9_+.-]+)/i)?.[1] || 'text').toLowerCase()
}

// eslint-disable-next-line react-refresh/only-export-components -- private to this helper module, which exports no component; an edit reaches its importers, which hot-swap
function FinalAnswerLink({ href = '', children = null, currentFilePath = '', ...props }) {
  const label = nodeText(children).trim()
  const isFootnoteLink = props['data-footnote-ref'] != null || props['data-footnote-backref'] != null
  if (isFootnoteLink && /^#[a-z0-9_:.~%-]+$/i.test(String(href || ''))) {
    const domProps = { ...props }
    delete domProps.node
    const className = [
      'final-answer-link text-accent underline decoration-current/50 underline-offset-2 hover:text-text-primary',
      domProps.className,
    ].filter(Boolean).join(' ')
    delete domProps.className
    return (
      <a href={href} className={className} {...domProps}>
        <InsideLinkContext.Provider value>{children}</InsideLinkContext.Provider>
      </a>
    )
  }
  return (
    <ProjectFileReferenceLink
      href={href}
      label={label}
      currentFilePath={currentFilePath}
      className="final-answer-link text-accent underline decoration-current/50 underline-offset-2 hover:text-text-primary"
      title={/^https?:\/\/\S+$/i.test(label) ? label : undefined}
      fallbackTag="span"
      markAsExternalUrl={/^https?:\/\//i.test(String(href || ''))}
    >
      <InsideLinkContext.Provider value>{children}</InsideLinkContext.Provider>
    </ProjectFileReferenceLink>
  )
}

function renderFileReferenceText(children, keyPrefix = 'file-reference', currentFilePath = '') {
  return React.Children.toArray(children).flatMap((child, childIndex) => {
    if (typeof child !== 'string') return child
    return tokenizeProjectFileReferences(child).map((segment, segmentIndex) => {
      if (segment.type !== 'file') return segment.value
      return (
        <ProjectFileReferenceLink
          key={`${keyPrefix}-${childIndex}-${segmentIndex}`}
          label={segment.value}
          filePath={segment.value}
          currentFilePath={currentFilePath}
          className="final-answer-file-reference cursor-pointer underline decoration-current/35 underline-offset-2 hover:text-text-primary"
          title={segment.value}
          fallbackTag="span"
        >
          {segment.value}
        </ProjectFileReferenceLink>
      )
    })
  })
}

function wrapPath(text) {
  if (text.length < 20) return text
  return text.split(/(?<=[/\\])/).map((part, index) => (
    <React.Fragment key={index}>{index > 0 && <wbr />}{part}</React.Fragment>
  ))
}

function inlineCodeFileReference(text = '') {
  // "a.ts:12, 30-34" is one file, so the spaces between its lines do not split it.
  const segments = tokenizeProjectFileReferences(text.replace(/(\d), +(?=\d)/g, '$1,'))
  return segments.length === 1 && segments[0]?.type === 'file' ? segments[0].value : ''
}

const DEFAULT_MARKDOWN_OPTIONS = Object.freeze({
  generatedArtifacts: Object.freeze([]),
  messageId: '',
  threadId: '',
  currentFilePath: '',
  planAnnotations: null,
  footnoteLabelId: 'footnote-label',
})

function buildAnnotationProps(planAnnotations, node, blockKind, children) {
  if (!planAnnotations) return {}
  const stagedBlockIds = planAnnotations.stagedBlockIds instanceof Set
    ? planAnnotations.stagedBlockIds
    : new Set(planAnnotations.stagedBlockIds || [])
  const blockText = nodeText(children).trim().slice(0, 4_000)
  const blockId = createPlanAnnotationBlockId(node, blockKind, blockText)
  return {
    'data-plan-annotation-block': 'true',
    'data-plan-block-id': blockId,
    'data-plan-block-kind': blockKind,
    'data-plan-annotation-active': planAnnotations.activeBlockId === blockId ? 'true' : undefined,
    'data-plan-changed': node?.properties?.dataPlanChanged,
    'data-plan-annotation-staged': stagedBlockIds.has(blockId) ? 'true' : undefined,
  }
}

function renderAnnotationAction(planAnnotations, node, blockKind, children) {
  if (!planAnnotations) return null
  const blockText = nodeText(children).trim().slice(0, 4_000)
  const blockId = createPlanAnnotationBlockId(node, blockKind, blockText)
  return (
    <button
      type="button"
      data-plan-annotation-action="true"
      className="plan-annotation-action"
      aria-label={planAnnotations.actionLabel}
      title={planAnnotations.actionLabel}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        planAnnotations.onAnnotate?.({
          blockId,
          blockKind,
          blockText,
          element: event.currentTarget.closest('[data-plan-annotation-block="true"]'),
        })
      }}
    >
      {/* An icon in the block's own right strip: a text pill lifted above the block covered the line
          before it wherever blocks sit close, as list items do. */}
      <Icon name="note-pencil" size={14} aria-hidden="true" />
    </button>
  )
}

function renderHeading(options, level, node, children, props = {}) {
  const Tag = `h${level}`
  const domProps = { ...props }
  delete domProps.node
  if (domProps.id === 'footnote-label') domProps.id = options.footnoteLabelId || 'footnote-label'
  const className = [
    `final-answer-heading final-answer-heading-${level}`,
    domProps.className,
  ].filter(Boolean).join(' ')
  delete domProps.className
  return (
    <Tag
      className={className}
      {...domProps}
      {...buildAnnotationProps(options.planAnnotations, node, 'heading', children)}
    >
      {children}
      {renderAnnotationAction(options.planAnnotations, node, 'heading', children)}
    </Tag>
  )
}

function buildMarkdownComponents(fallbackOptions = DEFAULT_MARKDOWN_OPTIONS, { readContext = true } = {}) {
  const useOptions = readContext
    ? function useContextOptions() { return React.useContext(FinalAnswerMarkdownOptionsContext) || fallbackOptions }
    : function useStaticOptions() { return fallbackOptions }
  const headingComponent = (level) => function FinalAnswerHeading({ node, children, ...props }) {
    const options = useOptions()
    return renderHeading(options, level, node, children, props)
  }
  return {
    code: React.memo(function FinalAnswerInlineCode({ className, children, ...props }) {
      const insideLink = React.useContext(InsideLinkContext)
      const options = useOptions()
      const domProps = { ...(props || {}) }
      delete domProps.node
      const text = nodeText(children)
      const filePath = insideLink ? '' : inlineCodeFileReference(text)
      if (filePath) {
        return (
          <ProjectFileReferenceLink
            filePath={filePath}
            label={filePath}
            currentFilePath={options.currentFilePath || ''}
            className={[className, 'final-answer-inline-code', 'final-answer-file-reference', 'cursor-pointer', 'underline', 'decoration-current/35', 'underline-offset-2', 'hover:text-text-primary'].filter(Boolean).join(' ')}
            missingClassName={[className, 'final-answer-inline-code'].filter(Boolean).join(' ')}
            title={filePath}
            fallbackTag="code"
          >
            {wrapPath(text)}
          </ProjectFileReferenceLink>
        )
      }
      return <code className={[className, 'final-answer-inline-code'].filter(Boolean).join(' ')} {...domProps}>{text}</code>
    }, (previous, next) => {
      // Appending a table row creates fresh syntax nodes for every unchanged code span.
      // Only the rendered props matter to the span and its project file lookup.
      const keys = Object.keys(previous)
      return keys.length === Object.keys(next).length
        && keys.every(key => key === 'node' || previous[key] === next[key])
    }),
    pre: function FinalAnswerPre({ node, children }) {
      const options = useOptions()
      if (!options.planAnnotations) return <FencedCodeBlock text={nodeText(children)} language={codeLanguage(children)} />
      return (
        <div className="final-answer-annotated-code" {...buildAnnotationProps(options.planAnnotations, node, 'code', children)}>
          <FencedCodeBlock text={nodeText(children)} language={codeLanguage(children)} />
          {renderAnnotationAction(options.planAnnotations, node, 'code', children)}
        </div>
      )
    },
    p: function FinalAnswerParagraph({ node, children }) {
      const options = useOptions()
      return (
        <p className="final-answer-paragraph" {...buildAnnotationProps(options.planAnnotations, node, 'paragraph', children)}>
          {renderFileReferenceText(children, 'paragraph', options.currentFilePath || '')}
          {renderAnnotationAction(options.planAnnotations, node, 'paragraph', children)}
        </p>
      )
    },
    ul: function FinalAnswerUnorderedList({ children }) { return <ul className="final-answer-list final-answer-list-unordered">{children}</ul> },
    ol: function FinalAnswerOrderedList({ children, start }) {
      return <ol className="final-answer-list final-answer-list-ordered" start={start}>{children}</ol>
    },
    li: function FinalAnswerListItem({ node, children, ...props }) {
      const options = useOptions()
      const className = ['final-answer-list-item', props.className].filter(Boolean).join(' ')
      return (
        <li {...props} className={className} {...buildAnnotationProps(options.planAnnotations, node, 'list-item', children)}>
          {renderFileReferenceText(children, 'list-item', options.currentFilePath || '')}
          {renderAnnotationAction(options.planAnnotations, node, 'list-item', children)}
        </li>
      )
    },
    h1: headingComponent(1),
    h2: headingComponent(2),
    h3: headingComponent(3),
    h4: headingComponent(4),
    h5: headingComponent(5),
    h6: headingComponent(6),
    blockquote: function FinalAnswerBlockquote({ children, node }) {
      const alertType = markdownAlertTypeOf(node)
      if (alertType) return <MarkdownAlertBlock type={alertType}>{children}</MarkdownAlertBlock>
      return <blockquote className="final-answer-blockquote">{children}</blockquote>
    },
    a: function FinalAnswerAnchor({ href, children, ...props }) {
      const options = useOptions()
      if (props['data-footnote-ref'] != null) props['aria-describedby'] = options.footnoteLabelId || 'footnote-label'
      if (href?.startsWith('#') && props['data-footnote-ref'] == null && props['data-footnote-backref'] == null) {
        return <span>{children}</span>
      }
      return <FinalAnswerLink href={href} currentFilePath={options.currentFilePath || ''} {...props}>{children}</FinalAnswerLink>
    },
    img: function FinalAnswerImg({ src = '', alt = '' }) {
      const options = useOptions()
      const artifact = resolveGeneratedArtifactImage(src, options.generatedArtifacts || [])
      if (artifact) {
        return (
          <GeneratedArtifactImage
            artifact={artifact}
            alt={alt}
            messageId={options.messageId || ''}
            threadId={options.threadId || ''}
          />
        )
      }
      return <AnswerImage key={src} src={src} alt={alt} />
    },
    hr: function FinalAnswerRule() { return <hr className="final-answer-rule" /> },
    table: FinalAnswerTable,
    thead: function FinalAnswerTableHead({ children }) { return <thead className="final-answer-table-head">{children}</thead> },
    tbody: function FinalAnswerTableBody({ children }) { return <tbody className="final-answer-table-body">{children}</tbody> },
    tr: function FinalAnswerTableRow({ children }) { return <tr className="final-answer-table-row">{children}</tr> },
    del: function FinalAnswerDeletion({ children, 'data-plan-removed': removed }) {
      return removed ? <PlanRemovedText text={nodeText(children)} /> : <del>{children}</del>
    },
    ins: function FinalAnswerInsertion({ children, 'data-plan-added': added }) {
      return <ins data-plan-added={added}>{renderFileReferenceText(children, 'insertion', useOptions().currentFilePath || '')}</ins>
    },
    th: function FinalAnswerTableHeader({ node, children, style }) {
      return <th scope="col" style={cellAlignment(style)} data-long={hasLongCode(node) || undefined} className="final-answer-table-header">{children}</th>
    },
    td: function FinalAnswerTableCell({ node, children, style }) {
      return <td style={cellAlignment(style)} data-long={hasLongCode(node) || undefined} className="final-answer-table-cell">{children}</td>
    },
    strong: function FinalAnswerStrong({ children }) { return <strong className="final-answer-strong">{children}</strong> },
    em: function FinalAnswerEmphasis({ children }) { return <em className="final-answer-emphasis">{children}</em> },
  }
}

const STABLE_FINAL_ANSWER_MARKDOWN_COMPONENTS = Object.freeze(buildMarkdownComponents(DEFAULT_MARKDOWN_OPTIONS, { readContext: true }))

// Returns module-level stable components when driven by FinalAnswerMarkdownOptionsContext (preventing
// subtree remounts on option updates), or a standalone bound map for direct SSR/test callers.
export function createFinalAnswerMarkdownComponents(options) {
  if (!options) return STABLE_FINAL_ANSWER_MARKDOWN_COMPONENTS
  const normalized = {
    generatedArtifacts: options.generatedArtifacts || [],
    messageId: options.messageId || '',
    threadId: options.threadId || '',
    currentFilePath: options.currentFilePath || '',
    planAnnotations: options.planAnnotations
      ? { ...options.planAnnotations, stagedBlockIds: new Set(options.planAnnotations.stagedBlockIds || []) }
      : null,
    footnoteLabelId: options.footnoteLabelId || 'footnote-label',
  }
  return buildMarkdownComponents(normalized, { readContext: false })
}
