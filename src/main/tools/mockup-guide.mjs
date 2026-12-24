// How to write an addom-mockup block. Models load it on demand, so it costs nothing on turns without one.
export const MOCKUP_GUIDE = `# Mockups (addom-mockup)

Write a fenced block with the language addom-mockup holding HTML. ADDOM runs it live in your reply, so its buttons, inputs and scripts work.

- Start with <title>, a short name for the mockup. Then the content, with its CSS in <style> and JavaScript in <script>. No <html>, <head> or <body> needed.
- Do not create or edit files to show a mockup unless the user asks for that.
- Everything goes in the block: no network, libraries, web fonts, remote images, storage, popups or nested frames. Draw icons as inline SVG and use data: images.
- Show realistic content, and make the states worth judging reachable: open menus, empty, error, long text.
- Say in the reply what works and what is only drawn.

## Size
- A card, menu, dialog, form, header or single feature shows in the chat, about 700 px wide, and so does a phone screen, drawn at its own width. Let the content set the height; avoid 100vh and position: fixed.
- Several options: one block each, with its name in the title, so each can be tried and discussed on its own.
- Only a whole desktop page, or a design that needs more width than the chat: add <meta name="viewport" content="width=1280"> after the title. The chat then shows a card that opens it in ADDOM's browser. Make it work at narrower widths too.

## Look
For a mockup of the user's project, use that project's own colours, fonts and components. Otherwise use these, which follow the app's light and dark theme: var(--bg), var(--surface), var(--border), var(--text), var(--text-muted), var(--accent), var(--on-accent), var(--font), var(--font-mono).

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
