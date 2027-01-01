export const BROWSER_CONSENT_GUIDANCE = 'For cookie/consent dialogs, choose Reject or Necessary only when available. If neither option exists, ask the user before accepting cookies or consent; never choose Accept all on your own.'
const BROWSER_READ_GUIDANCE = ' Use read_text for page text; execute_js may require additional approval.'

export const WEB_AND_COMMAND_TOOLS = [
{
    name: 'fetch_page',
    description: 'Fetch a public HTTP/HTTPS page and return readable text. Use this for documentation or fresh web context. For blocked direct fetches (401/403/429/503 or challenge pages), do not loop direct retries in the same turn and do not route through third-party reader or mirror services; report the page as blocked. Private IPs and localhost are blocked.',
    parameters: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'The full URL.',
        },
        reason: {
          type: 'string',
          description: 'Why you need this URL.',
        },
      },
      required: ['url', 'reason'],
    },
  },
  {
    name: 'browser_action',
    description: 'A real browser built into ADDOM, for JavaScript pages, interaction, screenshots and UI diagnostics. Never install browser packages or run browser CLIs. Prefer inspect/find_elements/list_options over guessing selectors; console_messages/network_errors show page errors. The page shows in the browser panel beside the chat, with up to 10 tabs, shared with the user. The browser skill (addom://skills/browser/SKILL.md) covers screenshots, tabs and project files. Offered in every mode; runtime enforces read-only modes. Delegated helpers do not get it. ' + BROWSER_CONSENT_GUIDANCE + BROWSER_READ_GUIDANCE,
    parameters: {
      type: 'object',
      properties: {
        // Some providers make the model write every field, in this order: the ones an action needs come first,
        // so it reaches them before a long run of unused options.
        action: {
          type: 'string',
          description: 'Inputs by action: navigate:url; find_elements:query; type/hover/wait_for:selector; click/double_click/right_click:selector or x,y; drag:selector or x,y, plus to_selector or to_x,to_y; answer_dialog/answer_download:accept; emulate:color_scheme or offline; type also needs text (empty string clears); fill_form:fields, to fill many at once; press:key, with selector to focus that element first; upload_file:path; open_file:path; execute_js:code; switch_tab:tab; select_option:selector plus value or label. Example: {"action":"wait_for","selector":"main"}. Other options are action-specific; omit unrelated fields.',
          enum: [
            'launch', 'set_viewport', 'emulate', 'inspect', 'find_elements', 'list_options', 'console_messages', 'network_errors',
            'navigate', 'screenshot', 'execute_js',
            'click', 'double_click', 'right_click', 'drag', 'answer_dialog', 'answer_download', 'type', 'fill_form', 'press', 'upload_file', 'read_text', 'close',
            'scroll', 'wait_for', 'get_page_info', 'select_option', 'hover',
            'start_recording', 'stop_recording', 'accessibility_tree',
            'list_tabs', 'new_tab', 'switch_tab', 'close_tab', 'open_file',
          ],
        },
        url: {
          type: 'string',
        },
        tab: {
          type: 'integer',
          description: 'Tab number from list_tabs, for switch_tab and close_tab (close_tab without it closes the tab in use). Page actions given it act on that tab.',
          minimum: 1,
        },
        selector: {
          type: 'string',
          description: 'CSS selector for element actions, screenshot, inspect, find_elements or list_options. upload_file: input[type="file"]; optional if the page has one or just asked. find_elements with mode="text" finds one.',
        },
        code: {
          type: 'string',
        },
        text: {
          type: 'string',
          description: 'type: replaces the field. answer_dialog: a prompt\'s answer.',
        },
        fields: {
          type: 'array',
          description: 'The fields of one form, each with a selector, or x and y in a PDF. Omit text to tick a box or option.',
          items: {
            type: 'object',
            properties: { selector: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, text: { type: 'string' } },
          },
        },
        key: {
          type: 'string',
          description: 'press: one real key or combination, like "Enter" or "ControlOrMeta+Shift+K". Without selector: the focused element. Ctrl+N, Ctrl+T or Ctrl+W never reach the page, and Ctrl+R or F5 does not reload it: navigate to its address again.',
          maxLength: 32,
        },
        value: {
          type: 'string',
        },
        label: {
          type: 'string',
        },
        query: {
          type: 'string',
          description: 'find_elements: what to find.',
        },
        path: {
          type: 'string',
          minLength: 1,
          description: 'One project file; files outside the project are blocked. open_file: dot files and folders never open. upload_file: the file to select; the page gets its contents and may send it at once, so it needs approval.',
        },
        accept: { type: 'boolean', description: 'true: OK, or save to Downloads.' },
        x: { type: 'number', description: 'CSS pixels of the visible page, for maps and canvases.' },
        y: { type: 'number' },
        to_selector: { type: 'string' },
        to_x: { type: 'number' },
        to_y: { type: 'number' },
        color_scheme: { type: 'string', enum: ['dark', 'light', 'auto'] },
        offline: { type: 'boolean' },
        download_id: { type: 'integer' },
        region: {
          type: 'object',
          description: 'screenshot: part of the visible page, in CSS pixels.',
          properties: { x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' } },
          required: ['x', 'y', 'width', 'height'],
        },
        full_page: {
          type: 'boolean',
          description: 'screenshot: the whole page; long pages reach you scaled down.',
        },
        print: { type: 'string', enum: ['A4', 'Letter'], description: 'screenshot: the whole page as printed.' },
        print_page: { type: 'integer' },
        capture_after_ms: { type: 'integer', description: 'With an input action (click, press, select_option…): also a screenshot this long after, mid-animation.' },
        name: {
          type: 'string',
          description: 'start_recording: a short file name, like "checkout-flow".',
          maxLength: 60,
        },
        mode: {
          type: 'string',
          description: 'find_elements.',
          enum: ['auto', 'text', 'role', 'label', 'name', 'placeholder', 'title', 'selector'],
          default: 'auto',
        },
        limit: {
          type: 'integer',
          description: 'Max rows (find_elements: up to 50).',
          default: 50,
          minimum: 1,
          maximum: 100,
        },
        level: {
          type: 'string',
          description: 'console_messages: "error" includes page errors.',
          enum: ['debug', 'info', 'log', 'warning', 'error', 'pageerror'],
        },
        status: {
          type: 'integer',
          description: 'network_errors: exact HTTP status.',
          minimum: 100,
          maximum: 599,
        },
        type: {
          type: 'string',
          description: 'network_errors: resource type, like fetch or script.',
        },
        include_hidden: {
          type: 'boolean',
          description: 'inspect, find_elements.',
          default: false,
        },
        element_index: {
          type: 'integer',
          description: 'Index from inspect/find_elements, for list_options without a selector.',
        },
        headless: {
          type: 'boolean',
          description: 'launch: keep the page out of the panel.',
          default: false,
        },
        preset: {
          type: 'string',
          description: 'Page size for "set_viewport": fit (follows the browser panel\'s size), desktop 1440x900, laptop 1280x800, tablet 768x1024 or phone 390x844; or width and height.',
          enum: ['fit', 'desktop', 'laptop', 'tablet', 'phone'],
        },
        width: {
          type: 'integer',
          description: 'set_viewport: CSS pixels.',
          minimum: 240,
          maximum: 3840,
        },
        height: {
          type: 'integer',
          minimum: 240,
          maximum: 3840,
        },
        direction: {
          type: 'string',
          enum: ['up', 'down'],
          default: 'down',
        },
        amount: {
          type: 'integer',
          description: 'scroll: pixels.',
          default: 500,
        },
        timeout_ms: {
          type: 'integer',
          description: 'wait_for only.',
          default: 5000,
          minimum: 1000,
          maximum: 30000,
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'run_command',
    description: 'Execute a shell command in the project root or subdirectory for builds, tests, scripts, and project-local installs. Adapt syntax to the runtime context. Set background=true for noninteractive servers or watchers; use terminal_session_open when a visible terminal or interactive input is needed. Set wake_on_exit=true for long finite commands (suites, builds, installs) to detach and wake you on exit instead of polling. Run installs under active permission mode instead of writing textual approval requests; follow if runtime policy blocks or reroutes.',
    parameters: {
      type: 'object',
      properties: {
        reason: {
          type: 'string',
          description: 'Always give: step name for the user, e.g. "Run unit tests".',
          maxLength: 1000,
        },
        command: {
          type: 'string',
          description: 'The shell command to execute, e.g. "npm install", "npm test", or "python -m pytest".',
        },
        timeout_ms: {
          type: 'number',
          description: 'Optional timeout in milliseconds. Defaults to 180000 (3 minutes).',
          default: 180000,
        },
        shell: {
          type: 'string',
          description: 'Optional shell preference: auto, powershell (pwsh is the same), cmd, bash, wsl, or sh.',
          enum: ['auto', 'powershell', 'pwsh', 'cmd', 'bash', 'wsl', 'sh'],
          default: 'auto',
        },
        cwd: {
          type: 'string',
          description: 'Optional working directory relative to project root (e.g. "frontend" or "packages/api").',
          default: '.',
        },
        background: {
          type: 'boolean',
          description: 'If true, starts detached and returns immediately. Use for persistent servers/watchers.',
          default: false,
        },
        wake_on_exit: {
          type: 'boolean',
          description: 'For long finite commands (suites, builds, installs): implies background=true and wakes you with exit status and output tail on exit, even if you pause your turn. Not for persistent servers.',
          default: false,
        },
      },
      required: ['command'],
    },
  },
  {
    name: 'list_background_commands',
    description: 'List ADDOM-managed background commands for this project (job IDs, command, cwd, shell, thread, status). Pass include_finished for recent ended jobs (last 10 per thread). Pass job_id for output tail (max 8,000 chars, untrusted data) and since cursor for incremental output. Pass wait=true (with optional wait_seconds) to wait without polling until job_id or this chat\'s wake_on_exit commands settle. ADDOM notifies you when jobs end (and wakes you for wake_on_exit jobs), except jobs from before restart.',
    parameters: {
      type: 'object',
      properties: {
        job_id: { type: 'string', minLength: 1, description: 'Registered background job ID whose recent output to return, such as bg-123456789-1.' },
        include_finished: { type: 'boolean', description: 'Also list recently ended jobs (the last 10 per thread).' },
        since: { type: 'integer', minimum: 0, description: 'With job_id: cursor from an earlier read; returns only new output.' },
        wait: { type: 'boolean', description: 'Wait until job_id (or this chat\'s wake_on_exit commands) finishes, up to wait_seconds.' },
        wait_seconds: { type: 'integer', minimum: 1, maximum: 600, description: 'Max wait in seconds when wait=true (default 180, max 600).' },
      },
    },
  },
  {
    name: 'stop_background_command',
    description: 'Stop a registered ADDOM-managed background command and its process tree in the current project. Available only in Execute mode. Use a job ID returned by list_background_commands or a prior run_command background result. Accepts no arbitrary PID; cannot stop another project\'s jobs.',
    parameters: {
      type: 'object',
      properties: { job_id: { type: 'string', minLength: 1, description: 'Registered background job ID, such as bg-123456789-1.' } },
      required: ['job_id'],
    },
  },
]
