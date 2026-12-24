/** Schemas of the tools that reread stored text and search the conversation. */

// The page of stored text a read returns, shared by read_tool_result and read_source.
// query comes first: strict OpenAI output writes keys in this order and every key is required,
// and runs looped on whitespace right after max_chars, where the nullable query still had to follow.
const STORED_TEXT_RANGE = {
  query: { type: 'string', description: 'First literal match or null for range.' },
  offset: { type: 'integer', minimum: 0, description: 'Default 0.' },
  max_chars: { type: 'integer', minimum: 1, maximum: 12000, description: 'Default 4000.' },
}

export const READ_TOOL_RESULT_TOOL = {
  name: 'read_tool_result',
  description: 'Continue a shortened tool output.',
  parameters: {
    type: 'object',
    properties: {
      handle: { type: 'string', pattern: '^spill_[A-Za-z0-9_-]{24,}$' },
      ...STORED_TEXT_RANGE,
    },
    required: ['handle'],
  },
}

export const READ_SOURCE_TOOL = {
  name: 'read_source',
  description: 'Reopen results, files, web pages or images. Disclose unread PDF pages.',
  parameters: {
    type: 'object',
    properties: {
      source_id: { type: 'string', pattern: '^(?:(?:chat_event:)?[1-9][0-9]*|attachment:att_[A-Za-z0-9_-]+)$' },
      result_id: { type: 'string', description: 'Multi-result only.' },
      page: { type: 'integer', minimum: 1, description: 'PDF page with relative offset.' },
      format: { type: 'string', enum: ['text', 'image'], description: 'PDF default text. Image for one scan or chart page.' },
      ...STORED_TEXT_RANGE,
    },
    required: ['source_id'],
  },
}

export const SEARCH_CONVERSATION_TOOL = {
  name: 'search_conversation',
  description: 'Find text in this whole conversation, old tool output included; a hit has the query or all its words. Returns source_ids and snippets, newest first.',
  parameters: {
    type: 'object',
    properties: {
      query: { type: 'string', minLength: 1, maxLength: 256 },
      before: { type: 'string', pattern: '^(?:chat_event:)?[1-9][0-9]*$', description: 'For older hits: the last hit\'s source_id.' },
    },
    required: ['query'],
  },
}
