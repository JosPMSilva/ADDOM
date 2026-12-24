import React from 'react'
import CodeSnippetBlock from './CodeSnippetBlock.jsx'
import MermaidDiagramBlock from '../markdown/MermaidDiagramBlock.jsx'
import { isMermaidLanguage } from '../markdown/mermaid-diagram-config.mjs'
import ChartBlock from './charts/ChartBlock.jsx'
import MockupBlock from './mockups/MockupBlock.jsx'
import { isMockupLanguage } from '../../../common/chat/mockup-spec.mjs'
import { isChartLanguage } from '../../../common/chat/chart-spec.mjs'

// A fenced block in an answer or a Markdown preview: a mermaid fence draws its diagram, a chart fence
// draws its chart, a mockup fence runs its page in a locked frame, any other language shows highlighted code.
export default function FencedCodeBlock({ text, language }) {
  if (isMermaidLanguage(language)) return <MermaidDiagramBlock text={text} />
  if (isChartLanguage(language)) return <ChartBlock text={text} />
  if (isMockupLanguage(language)) return <MockupBlock text={text} />
  return <CodeSnippetBlock text={text} language={language} />
}
