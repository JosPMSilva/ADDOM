// How to write an addom-mockup block. Models load it on demand, so it costs nothing on turns without one.
export const MOCKUP_GUIDE = `# Mockups (addom-mockup)

Write a fenced block with the language addom-mockup holding HTML. ADDOM runs it live in your reply, so its buttons, inputs and scripts work.

- Start with <title>, a short name for the mockup. Then the content, with its CSS in <style> and JavaScript in <script>. No <html>, <head> or <body> needed.
- Do not create or edit files to show a mockup unless the user asks for that. Pictures, textures and fonts it needs are the exception, see Images.
- Everything else goes in the block: no network, libraries, remote images, storage, popups or nested frames. Draw icons as inline SVG.
- Show realistic content, and make the states worth judging reachable: open menus, empty, error, long text.
- Say in the reply what works and what is only drawn.

## Size
- A card, menu, dialog, form, header or single feature shows in the chat, about 700 px wide, and so does a phone screen, drawn at its own width. Give a small design its natural width instead of stretching it to fill: its card shrinks to fit. Let the content set the height; avoid 100vh and position: fixed.
- Several options: one block each, with its name in the title, so each can be tried and discussed on its own.
- Only when the design itself is a whole desktop page or needs more width than the chat: add <meta name="viewport" content="width=1280"> after the title. The chat then shows it shrunk to fit, with small text. It has no padding around it. Make it work at narrower widths too.
- Every mockup has a button that opens it in ADDOM's browser, whatever its size. Only the user can press it, so when they want it there too, write the block as usual, without the viewport tag, and point them to the button. Do not say you will open it or have opened it.

## Images
- Use the project's own images and fonts by their path from the project folder: <img src="project:src/assets/logo.svg">, url(project:public/hero.webp), or image.src = 'project:textures/earth.jpg' in a script, also for canvas and WebGL. Write each path in full, never built from parts, with %20 for a space. PNG, JPEG, WebP, GIF, AVIF, SVG, ICO, WOFF, TTF and OTF work, 24 MB together.
- An image of this chat, attached by the user or made with generate_image, works as attachment:att_… with its attachment id, without saving it to the project.
- When the design needs an illustration, texture, icon art or backdrop that does not exist yet, and generate_image is among your tools, make it with that. It is billed to the user's OpenAI API key, so make only what the design needs, usually one to three images, at low or medium quality for a draft. Never pass a generated picture off as a photograph of a real place, person or thing.
- When real pictures would make the design better and the project has none that fit, download them into the project first with a command, into its usual assets folder, from a source whose licence allows it. ADDOM asks the user when that needs approval. Check that the file is a picture, resize it when it is far larger than shown, and say in the reply where each one came from and its licence.

## Look
For a mockup of the user's project, look at the project before you draw: the page or component you are changing, its styles, and its logo and icons. Start from what is there and use its own colours, fonts, components, wording and logo, unless the user asks for a new look. When the project has a logo, copy its SVG into the block as it is; draw a new one only when the user asks for one or the project has none.

For anything else use these, which follow the app's light and dark theme: var(--bg), var(--surface), var(--border), var(--text), var(--text-muted), var(--accent), var(--on-accent), var(--font), var(--font-mono).

## Example
\`\`\`addom-mockup
<title>Volume control</title>
<style>.row{display:flex;gap:12px;align-items:center}</style>
<label class="row">Volume <input id="v" type="range" value="40"> <output id="o">40</output></label>
<script>v.oninput = () => { o.textContent = v.value }</script>
\`\`\``

export function mockupGuide() {
  return { guide: MOCKUP_GUIDE }
}
