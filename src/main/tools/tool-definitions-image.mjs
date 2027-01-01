/** Image tool schemas. Offered only on the ChatGPT plan route when an OpenAI API key is saved. */

export const IMAGE_TOOLS = [
  {
    name: 'generate_image',
    description: 'Make or edit one image with OpenAI image generation, billed to the user\'s OpenAI API key. The image appears under your final answer. Use it when the user asks for a picture, illustration, logo, icon or photo, or to change one, or when a mockup you are making needs artwork; write an SVG or code only when they ask for one. To edit, pass the attachment ids of the source images (thread attachments or earlier generate_image results). To put the image in the project, call save_attachment with the attachment_id it returns.',
    parameters: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description: 'What the image shows, or what to change in the source images: subject, style, composition, colors and any text it contains.',
        },
        images: {
          type: 'array',
          items: { type: 'string' },
          maxItems: 16,
          description: 'Attachment ids of png, jpeg or webp images to edit or use as references. Leave out to make a new image.',
        },
        size: {
          type: 'string',
          enum: ['auto', '1024x1024', '1536x1024', '1024x1536'],
          description: 'Square, landscape or portrait. auto lets the model choose.',
        },
        quality: {
          type: 'string',
          enum: ['auto', 'low', 'medium', 'high'],
          description: 'low for quick drafts and variations, high for final art, detail and text in the image. Leave out for the user\'s default.',
        },
        format: {
          type: 'string',
          enum: ['png', 'webp', 'jpeg'],
          description: 'png for logos, icons and anything with transparency or sharp edges, jpeg for photos, webp for small files. Leave out for the user\'s default.',
        },
        background: {
          type: 'string',
          enum: ['auto', 'transparent', 'opaque'],
          description: 'transparent for a cutout such as a logo or icon.',
        },
        complexity: {
          type: 'string',
          enum: ['low', 'medium', 'high'],
          description: 'Planning effort. low for focused edits such as a new background; high (the default) for dense text, complex layouts and many objects.',
        },
      },
      required: ['prompt'],
    },
  },
]
