/** The agents' tool for the user's automations. What it may do is decided in automations/automation-tool.mjs. */

export const AUTOMATION_ACTIONS = ['list', 'create', 'change', 'pause', 'resume', 'delete', 'run_now', 'end', 'worth_a_look']
export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

export const AUTOMATION_TOOLS = [
  {
    name: 'automations',
    description: "List, create and change this project's automations. An automation starts a new chat with its prompt at set times, while ADDOM is open. Use it when the user wants something later, repeatedly or on a schedule. Always list first. Create a new one for a new task, even if another runs at the same times. Change an existing one, also one the user made, only when the user refers to it or it already does this same task; ask which one if two could be meant. In a change pass only what changes. The user confirms each create, change, resume and delete on a card, so do not ask in text first.",
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: AUTOMATION_ACTIONS, description: 'Only in a chat an automation started: end stops the automation for good, worth_a_look tells the user what this run found, in note.' },
        id: { type: 'string', description: 'The automation, from list. With list, shows that one in full.' },
        name: { type: 'string', description: 'A short name the user will recognise.' },
        prompt: { type: 'string', description: 'What the agent should do each time, complete in itself: the new chat knows nothing of this one. Say what to report, and to use worth_a_look if the user should only hear about problems.' },
        schedule: {
          type: 'object',
          description: 'once needs date and time; interval needs every_minutes; days needs days and time. In a change, only the parts that change.',
          properties: {
            kind: { type: 'string', enum: ['once', 'interval', 'days'] },
            date: { type: 'string', description: 'YYYY-MM-DD.' },
            time: { type: 'string', description: "HH:MM, 24-hour, the user's local time." },
            every_minutes: { type: 'integer', description: 'From 5 to 10080.' },
            days: { type: 'array', items: { type: 'string', enum: WEEKDAYS } },
          },
          additionalProperties: false,
        },
        ends_on: { type: 'string', description: 'YYYY-MM-DD, the last day it runs. A new repeating one needs it: if the user did not say until when, do not ask; use 30 days from today and tell them. In a change, only when the user asks; none takes it away.' },
        provider: { type: 'string', description: 'provider, model and effort only when the user names others than this chat uses.' },
        model: { type: 'string' },
        effort: { type: 'string' },
        permission_mode: { type: 'string', enum: ['ask', 'autonomy', 'full_access'], description: "Never wider than this chat's. Left out, it is this chat's, but at most autonomy." },
        stop_after_minutes: { type: 'integer', enum: [30, 60] },
        note: { type: 'string', description: 'worth_a_look: one sentence for the user.' },
      },
      required: ['action'],
    },
  },
]
