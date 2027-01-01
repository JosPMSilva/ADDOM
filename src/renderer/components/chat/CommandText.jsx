import React from 'react'
import CopyBlockButton from './CopyBlockButton.jsx'
import { buildCommandLines } from './command-display.mjs'
import { useHighlightLanguagesVersion } from './composer-highlight.mjs'
import { useHighlightTheme } from './highlight-theme-loader.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'

const NO_LIGATURES = { fontVariantLigatures: 'none' }
// A line may wrap after a dash, which would part an option from its own dash.
const isShortOption = (token) => token.className === 'hljs-attr' && token.text.startsWith('-') && token.text.length <= 40
const tokensOf = (line) => line.map((token, index) => (
  token.className ? <span key={index} className={isShortOption(token) ? `${token.className} whitespace-nowrap` : token.className}>{token.text}</span> : token.text
))

function useCommandLines(command, shell, layout) {
  useHighlightTheme(true)
  const version = useHighlightLanguagesVersion()
  // Live output re-renders the step many times a second; the command itself does not change.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the version stands for grammars that loaded
  return React.useMemo(() => buildCommandLines(command, { shell, layout }), [command, shell, layout, version])
}

/** A command in colour with its own line breaks and nothing added, for a decision about what runs. */
export function CommandText({ command = '', shell = '' }) {
  const lines = useCommandLines(command, shell, false)
  return lines.map((line, index) => <React.Fragment key={index}>{index > 0 ? '\n' : ''}{tokensOf(line)}</React.Fragment>)
}

/**
 * A command to read: coloured, one statement to a line, wrapped lines stepped in, and a copy button
 * that gives the command as it ran. A long one scrolls.
 */
export default function CommandBlock({ command = '', shell = '', prompt = false, className = '', ...rest }) {
  const { t } = useRendererTranslation(['core'])
  const lines = useCommandLines(command, shell, true)
  return (
    <div className="relative">
      <pre
        {...rest}
        tabIndex={0}
        className={`exec-output-scroll max-h-56 select-text overflow-y-auto py-2 pl-3 pr-9 font-mono text-text-primary outline-none focus-inset ${className}`}
        style={NO_LIGATURES}
      >
        {lines.map((line, index) => {
          const indent = (line[0]?.text.match(/^ */u)?.[0].length || 0) + 2
          return (
            <span key={index} className="block whitespace-pre-wrap [overflow-wrap:anywhere]" style={{ paddingLeft: `${indent}ch`, textIndent: `-${indent}ch` }}>
              {prompt && index === 0 ? <span className="select-none text-text-tertiary" aria-hidden="true">$ </span> : null}
              {line.length > 0 ? tokensOf(line) : '\u200b'}
            </span>
          )
        })}
      </pre>
      <CopyBlockButton
        text={command}
        variant="ghost"
        className="absolute right-2 top-1.5"
        idleLabel={t('messageActions.copy', { defaultValue: 'Copy' })}
        copiedLabel={t('messageActions.copied', { defaultValue: 'Copied' })}
        failedLabel={t('messageActions.copyFailed', { defaultValue: 'Copy failed' })}
      />
    </div>
  )
}
