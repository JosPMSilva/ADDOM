export const CHAT_COMPANION_GIT = 'git'
export const CHAT_COMPANION_AGENTS = 'agents'
export const CHAT_COMPANION_JOBS = 'jobs'
// The views the panel keeps one of, whatever the thread: Git, Agents and Commands.
const SINGLETON_LABELS = { git: 'Git', agents: 'Agents', jobs: 'Commands' }
export function isSingletonChatCompanion(value = '') {
  return Object.hasOwn(SINGLETON_LABELS, String(value || '').trim().toLowerCase())
}
export const CHAT_COMPANION_DOCUMENT = 'document'
export const CHAT_COMPANION_PREVIEW = 'preview'
export const CHAT_COMPANION_CHANGES = 'changes'
export const CHAT_COMPANION_NOTES = 'notes'
export const CHAT_COMPANION_TERMINAL = 'terminal'
export const CHANGES_SCOPE_TURN = 'turn'
export const CHANGES_SCOPE_ALL = 'all'
export const CHAT_COMPANION_MODE_SPLIT = 'split'
export const CHAT_COMPANION_MODE_FOCUSED = 'focused'
// The panel has one width, whatever tab it shows: opening or switching tabs never resizes it, and
// a resize applies to every tab. Every tab is built to read at the minimum.
export const DEFAULT_CHAT_COMPANION_WIDTH = 320
export const MIN_CHAT_COMPANION_WIDTH = 260
export const MAX_CHAT_COMPANION_WIDTH = 760
export const MAX_OPEN_DOCUMENT_COMPANIONS = 6
export const CHAT_COMPANION_AREA_TOP = 'top'
export const CHAT_COMPANION_AREA_BOTTOM = 'bottom'

const VIEW_TYPE_PATTERN = /^[a-z][a-z0-9_-]*$/
const DOCUMENT_KEY_PREFIX = `${CHAT_COMPANION_DOCUMENT}:`
const PREVIEW_KEY_PREFIX = `${CHAT_COMPANION_PREVIEW}:`
const CHANGES_KEY_PREFIX = `${CHAT_COMPANION_CHANGES}:`
const NOTES_KEY_PREFIX = `${CHAT_COMPANION_NOTES}:`
const TERMINAL_KEY_PREFIX = `${CHAT_COMPANION_TERMINAL}:`
const KEYED_VIEW_PREFIXES = [DOCUMENT_KEY_PREFIX, PREVIEW_KEY_PREFIX, CHANGES_KEY_PREFIX, NOTES_KEY_PREFIX, TERMINAL_KEY_PREFIX]

function clean(value = '') {
  return String(value || '').trim().toLowerCase()
}

export function normalizeChatCompanion(value = '') {
  const raw = String(value || '').trim()
  const normalized = clean(raw)
  if (isSingletonChatCompanion(normalized)) return normalized
  return KEYED_VIEW_PREFIXES.some((prefix) => normalized.startsWith(prefix)) ? raw : ''
}

/**
 * Narrowest chat that stays usable beside a Git or Agents panel: the composer's mode,
 * provider, and send controls need more room than when reading a document. With the default
 * Projects width it lets a default window (1280×820) keep chat and Changes side by side.
 */
export const MIN_CHAT_WIDTH_BESIDE_PANEL = 480

/** Takes over the chat area only when the measured workspace cannot keep both panes usable. */
export function shouldUseChatCompanionTakeover(availableWidth = 0) {
  const width = Number(availableWidth)
  if (!Number.isFinite(width) || width <= 0) return false
  return width < MIN_CHAT_COMPANION_WIDTH + MIN_CHAT_WIDTH_BESIDE_PANEL
}

// The same for every tab: the panel grows as far as the chat beside it allows.
export function resolveChatCompanionMaximumWidth(viewportWidth = 0) {
  const viewport = Number(viewportWidth)
  if (!Number.isFinite(viewport) || viewport <= 0) return MAX_CHAT_COMPANION_WIDTH
  return Math.max(MIN_CHAT_COMPANION_WIDTH, Math.floor(viewport))
}

/**
 * The widest panel that still leaves the chat its minimum in the measured workspace. Beside
 * the chat, the panel gives way first; the chat is hidden only when even the narrowest panel
 * does not fit.
 */
export function resolveChatCompanionSplitMaximumWidth(availableWidth = 0, viewportWidth = 0) {
  const maximum = resolveChatCompanionMaximumWidth(viewportWidth)
  const width = Number(availableWidth)
  if (!Number.isFinite(width) || width <= 0) return maximum
  return Math.max(MIN_CHAT_COMPANION_WIDTH, Math.min(maximum, Math.floor(width - MIN_CHAT_WIDTH_BESIDE_PANEL)))
}

/** How far past the chat's minimum a drag goes before the projects list folds away. */
export const CHAT_COMPANION_RAIL_FOLD_OVERDRAG = 32
/** How far past the last width a drag goes before releasing expands the browser. */
export const CHAT_COMPANION_EXPAND_OVERDRAG = 96
const CHAT_COMPANION_DRAG_HYSTERESIS = 16

/**
 * One step of a browser panel drag. Past the chat's minimum, the drag first folds the
 * projects list (when it sits beside the chat) and then offers to expand on release; each
 * step undoes itself when the drag comes back. `availableWidth` is the panel plus the chat
 * with the projects list shown; `railWidth` is the list's width, or 0 when it cannot fold.
 */
export function resolveChatCompanionDragStage({
  requestedWidth = 0,
  availableWidth = 0,
  railWidth = 0,
  railFolded = false,
  expand = false,
  canExpand = false,
} = {}) {
  const minimum = MIN_CHAT_COMPANION_WIDTH
  const requested = Number(requestedWidth) || 0
  const fold = Math.max(0, Number(railWidth) || 0)
  const limitWithRail = Math.max(minimum, Math.floor(Number(availableWidth) - MIN_CHAT_WIDTH_BESIDE_PANEL))
  let folded = fold > 0 && railFolded === true
  if (fold > 0) {
    folded = folded
      ? requested > limitWithRail
      : requested > limitWithRail + CHAT_COMPANION_RAIL_FOLD_OVERDRAG
  }
  const limit = folded ? limitWithRail + fold : limitWithRail
  const expandAt = limit + CHAT_COMPANION_EXPAND_OVERDRAG
  const expanding = canExpand === true && (expand === true
    ? requested > expandAt - CHAT_COMPANION_DRAG_HYSTERESIS
    : requested > expandAt)
  return {
    width: Math.round(Math.min(limit, Math.max(minimum, requested))),
    railFolded: folded,
    expand: expanding,
  }
}

export function clampChatCompanionWidth(value, viewportWidth = 0) {
  const minimum = MIN_CHAT_COMPANION_WIDTH
  const requested = Number(value)
  const maximum = resolveChatCompanionMaximumWidth(viewportWidth)
  const next = Number.isFinite(requested) ? requested : DEFAULT_CHAT_COMPANION_WIDTH
  return Math.round(Math.min(maximum, Math.max(minimum, next)))
}

export const MIN_CHAT_COMPANION_AREA_HEIGHT = 120
const MIN_SPLIT_RATIO = 0.15
const MAX_SPLIT_RATIO = 0.85
// A tall page leaves the view below enough room to work in; the divider can still give it more.
const MAX_FITTED_RATIO = 0.6

/** The top area's share of the panel height, or null to let the top view choose. */
export function clampChatCompanionSplitRatio(value) {
  if (value === null || value === undefined || value === '') return null
  const ratio = Number(value)
  if (!Number.isFinite(ratio)) return null
  return Math.round(Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, ratio)) * 1000) / 1000
}

/** Pointer and keyboard endpoints respect the ratio that will be saved on release. */
export function resolveChatCompanionAreaResizeBounds(availableHeight = 0) {
  const available = Math.max(0, Math.round(Number(availableHeight) || 0))
  const minimum = Math.min(Math.floor(available / 2), Math.max(MIN_CHAT_COMPANION_AREA_HEIGHT, Math.ceil(available * MIN_SPLIT_RATIO)))
  return { minimum, maximum: available - minimum }
}

/**
 * Height in px of the top area when the panel shows two. A ratio set with the divider
 * wins; otherwise a view that reports a page shape (the website preview) gets the height
 * that shows its page whole at the panel width, up to a limit, and other views share the height evenly.
 */
export function resolveChatCompanionTopAreaHeight({ availableHeight = 0, width = 0, ratio = null, fit = null } = {}) {
  const available = Number(availableHeight)
  if (!Number.isFinite(available) || available <= 0) return 0
  const minimum = Math.min(MIN_CHAT_COMPANION_AREA_HEIGHT, available / 2)
  const aspectRatio = Number(fit?.aspectRatio)
  const panelWidth = Number(width)
  let height = available / 2
  if (ratio !== null && ratio !== undefined && Number.isFinite(Number(ratio))) {
    height = available * Number(ratio)
  } else if (Number.isFinite(aspectRatio) && aspectRatio > 0 && Number.isFinite(panelWidth) && panelWidth > 0) {
    height = Math.min(available * MAX_FITTED_RATIO, panelWidth / aspectRatio + Math.max(0, Number(fit?.chromeHeight) || 0))
  }
  return Math.round(Math.min(available - minimum, Math.max(minimum, height)))
}

export function createChatCompanionViewRegistry(descriptors = []) {
  const registry = new Map()
  for (const descriptor of Array.isArray(descriptors) ? descriptors : []) {
    const type = clean(descriptor?.type)
    if (!VIEW_TYPE_PATTERN.test(type)) {
      throw new TypeError(`Invalid companion view type: ${String(descriptor?.type || '')}`)
    }
    if (registry.has(type)) throw new TypeError(`Duplicate companion view type: ${type}`)
    registry.set(type, Object.freeze({
      type,
      singleton: descriptor?.singleton === true,
      opensOnTop: descriptor?.opensOnTop === true,
      opensBelow: descriptor?.opensBelow === true,
    }))
  }
  return registry
}

export const CHAT_COMPANION_VIEW_REGISTRY = createChatCompanionViewRegistry([
  { type: CHAT_COMPANION_GIT, singleton: true },
  { type: CHAT_COMPANION_AGENTS, singleton: true },
  // The commands left running in the background, from every thread.
  { type: CHAT_COMPANION_JOBS, singleton: true },
  { type: CHAT_COMPANION_DOCUMENT, singleton: false },
  // One website preview per thread; it opens above the other views, sized to its page.
  { type: CHAT_COMPANION_PREVIEW, singleton: false, opensOnTop: true },
  // One Changes view per thread: the files its turns changed, one turn or all of them.
  { type: CHAT_COMPANION_CHANGES, singleton: false },
  // One Notes view per thread: the notes its task lists keep.
  { type: CHAT_COMPANION_NOTES, singleton: false },
  // One Terminal view per thread: its shells. Beside another view it opens below, as an editor's panel does.
  { type: CHAT_COMPANION_TERMINAL, singleton: false, opensBelow: true },
])

/** The Terminal view of a thread: the shells it and its model opened. */
export function createTerminalCompanionView(payload = {}) {
  const threadId = String(payload?.threadId || '').trim()
  if (!threadId) return null
  return {
    key: `${TERMINAL_KEY_PREFIX}${encodeURIComponent(threadId)}`,
    type: CHAT_COMPANION_TERMINAL,
    threadId,
    label: String(payload?.label || '').trim() || 'Terminal',
  }
}

/** The Changes view of a thread; `turnId` picks the turn shown in the "This turn" scope. */
export function createChangesCompanionView(payload = {}) {
  const threadId = String(payload?.threadId || '').trim()
  if (!threadId) return null
  return {
    key: `${CHANGES_KEY_PREFIX}${encodeURIComponent(threadId)}`,
    type: CHAT_COMPANION_CHANGES,
    threadId,
    turnId: String(payload?.turnId || '').trim(),
    scope: clean(payload?.scope) === CHANGES_SCOPE_ALL ? CHANGES_SCOPE_ALL : CHANGES_SCOPE_TURN,
    label: String(payload?.label || '').trim() || 'Changes',
  }
}

/** The Notes view of a thread: the notes the model keeps beside its task lists. */
export function createNotesCompanionView(payload = {}) {
  const threadId = String(payload?.threadId || '').trim()
  if (!threadId) return null
  return {
    key: `${NOTES_KEY_PREFIX}${encodeURIComponent(threadId)}`,
    type: CHAT_COMPANION_NOTES,
    threadId,
    label: String(payload?.label || '').trim() || 'Notes',
  }
}

/** One page of a thread's browser; without a tab id, the Browser before it has a page. */
export function createPreviewCompanionView(payload = {}) {
  const threadId = String(payload?.threadId || '').trim()
  if (!threadId) return null
  const tabId = Number.isSafeInteger(payload?.tabId) && payload.tabId > 0 ? payload.tabId : 0
  return {
    key: `${PREVIEW_KEY_PREFIX}${encodeURIComponent(threadId)}${tabId ? `/${tabId}` : ''}`,
    type: CHAT_COMPANION_PREVIEW,
    threadId,
    ...(tabId ? { tabId } : {}),
    label: String(payload?.label || '').trim() || 'Preview',
  }
}

function normalizeDocumentPath(value = '') {
  return String(value || '').trim().replace(/\\/g, '/').replace(/^\.\//, '')
}

function documentKey(projectId = '', filePath = '') {
  const project = clean(projectId)
  const normalizedPath = normalizeDocumentPath(filePath).toLowerCase()
  return `${DOCUMENT_KEY_PREFIX}${encodeURIComponent(project)}:${encodeURIComponent(normalizedPath)}`
}

// The document a view was opened with. Every dock change rebuilds the views, so the snapshot keeps
// its identity: a new object would tell the document view it was reopened, and it would redraw from
// the old snapshot before reading the current copy again.
function snapshotOf(payload = {}) {
  return payload?.initialDocument && typeof payload.initialDocument === 'object' ? payload.initialDocument : null
}

export function createDocumentCompanionView(payload = {}) {
  const requestedSourceKind = clean(payload?.sourceKind)
  const sourceKind = requestedSourceKind === 'evidence'
    ? 'evidence'
    : requestedSourceKind === 'managed_plan' ? 'managed_plan' : 'project'
  if (sourceKind === 'managed_plan') {
    const planId = String(payload?.planId || '').trim()
    const projectRoot = String(payload?.projectRoot || '').trim()
    const threadId = String(payload?.threadId || '').trim()
    if (!planId || !projectRoot || !threadId) throw new TypeError('Managed plan companion requires project, thread, and plan identity.')
    return {
      key: `${DOCUMENT_KEY_PREFIX}managed-plan:${encodeURIComponent(threadId)}:${encodeURIComponent(planId)}`,
      type: CHAT_COMPANION_DOCUMENT,
      projectId: 'managed-plan',
      filePath: `managed-plan/${planId}.md`,
      sourceKind,
      projectRoot,
      threadId,
      planId,
      label: String(payload?.initialDocument?.name || '').trim() || 'Plan.md',
      originSelector: String(payload?.originSelector || '').trim(),
      originViewKey: String(payload?.originViewKey || '').trim(),
      initialDocument: snapshotOf(payload),
    }
  }
  const projectId = String(payload?.projectId || (sourceKind === 'evidence' ? 'evidence' : '')).trim()
  const filePath = normalizeDocumentPath(payload?.filePath)
  if (!projectId || !filePath) throw new TypeError('Document companion requires projectId and filePath.')
  const sourceFilePath = sourceKind === 'evidence' ? normalizeDocumentPath(payload?.sourceFilePath) : ''
  const label = (sourceFilePath || filePath).split('/').filter(Boolean).pop() || 'Document'
  return {
    key: documentKey(projectId, filePath),
    type: CHAT_COMPANION_DOCUMENT,
    projectId,
    filePath,
    sourceKind,
    sourceRoot: sourceKind === 'evidence' ? normalizeDocumentPath(payload?.sourceRoot) : '',
    sourceFilePath,
    label,
    originSelector: String(payload?.originSelector || '').trim(),
    originViewKey: String(payload?.originViewKey || '').trim(),
    initialDocument: snapshotOf(payload),
  }
}

function normalizeView(view = null) {
  if (!view || typeof view !== 'object') return null
  const type = clean(view.type)
  if (!CHAT_COMPANION_VIEW_REGISTRY.has(type)) return null
  if (type === CHAT_COMPANION_DOCUMENT) return createDocumentCompanionView(view)
  if (type === CHAT_COMPANION_PREVIEW) return createPreviewCompanionView(view)
  if (type === CHAT_COMPANION_CHANGES) return createChangesCompanionView(view)
  if (type === CHAT_COMPANION_NOTES) return createNotesCompanionView(view)
  if (type === CHAT_COMPANION_TERMINAL) return createTerminalCompanionView(view)
  return {
    key: type,
    type,
    label: String(view.label || SINGLETON_LABELS[type]).trim(),
  }
}

function normalizeArea(value = '') {
  return clean(value) === CHAT_COMPANION_AREA_BOTTOM ? CHAT_COMPANION_AREA_BOTTOM : CHAT_COMPANION_AREA_TOP
}

function otherArea(area = '') {
  return area === CHAT_COMPANION_AREA_BOTTOM ? CHAT_COMPANION_AREA_TOP : CHAT_COMPANION_AREA_BOTTOM
}

function viewsInArea(views = [], area = CHAT_COMPANION_AREA_TOP) {
  return views.filter((view) => view.area === area)
}

function opensOnTop(type = '') {
  return CHAT_COMPANION_VIEW_REGISTRY.get(clean(type))?.opensOnTop === true
}

function opensBelow(type = '') {
  return CHAT_COMPANION_VIEW_REGISTRY.get(clean(type))?.opensBelow === true
}

/**
 * Keeps at most two areas: the top one fills first, tabs stay grouped by area, and
 * each area shows a view it holds. The focused view (activeKey) is its area's current view.
 */
function settleDockAreas({ views = [], activeKey = '', areaKeys = {} } = {}) {
  let settled = Array.isArray(views) ? views : []
  if (settled.length > 0 && !settled.some((view) => view.area === CHAT_COMPANION_AREA_TOP)) {
    settled = settled.map((view) => ({ ...view, area: CHAT_COMPANION_AREA_TOP }))
  }
  settled = [...viewsInArea(settled, CHAT_COMPANION_AREA_TOP), ...viewsInArea(settled, CHAT_COMPANION_AREA_BOTTOM)]
  const requestedActive = String(activeKey || '').trim()
  const activeView = settled.find((view) => view.key === requestedActive) || null
  const currentViewKey = (area) => {
    if (activeView?.area === area) return activeView.key
    const requested = String(areaKeys?.[area] || '').trim()
    const inArea = viewsInArea(settled, area)
    return inArea.some((view) => view.key === requested) ? requested : inArea[0]?.key || ''
  }
  return {
    views: settled,
    activeKey: activeView?.key || '',
    areaKeys: {
      [CHAT_COMPANION_AREA_TOP]: currentViewKey(CHAT_COMPANION_AREA_TOP),
      [CHAT_COMPANION_AREA_BOTTOM]: currentViewKey(CHAT_COMPANION_AREA_BOTTOM),
    },
  }
}

function normalizeDockState(state = {}) {
  const views = []
  const seen = new Set()
  for (const rawView of Array.isArray(state?.views) ? state.views : []) {
    const view = normalizeView(rawView)
    if (!view || seen.has(view.key)) continue
    seen.add(view.key)
    views.push({ ...view, area: normalizeArea(rawView.area) })
  }
  return settleDockAreas({ views, activeKey: state?.activeKey, areaKeys: state?.areaKeys })
}

/** True when the panel is open and the view is the current one of its area. */
export function isChatCompanionViewVisible(state = {}, viewKey = '') {
  const key = String(viewKey || '').trim()
  if (!key || !String(state?.activeKey || '').trim()) return false
  return state.activeKey === key
    || state?.areaKeys?.[CHAT_COMPANION_AREA_TOP] === key
    || state?.areaKeys?.[CHAT_COMPANION_AREA_BOTTOM] === key
}

export function isChatCompanionDockSplit(state = {}) {
  return (Array.isArray(state?.views) ? state.views : []).some((view) => view?.area === CHAT_COMPANION_AREA_BOTTOM)
}

export function filterChatCompanionViews(state = {}, keep = () => true) {
  const current = normalizeDockState(state)
  const views = current.views.filter((view) => keep(view))
  const departedActive = current.activeKey
    ? current.views.find((view) => view.key === current.activeKey)
    : null
  const survivingShownView = current.activeKey
    ? views.find((view) => current.areaKeys[view.area] === view.key)
    : null
  const survivingSameAreaView = departedActive
    ? views.find((view) => view.area === departedActive.area)
    : null
  const fallbackActiveKey = current.activeKey
    ? survivingShownView?.key || survivingSameAreaView?.key || views[0]?.key || ''
    : ''
  return settleDockAreas({
    views,
    activeKey: views.some((view) => view.key === current.activeKey) ? current.activeKey : fallbackActiveKey,
    areaKeys: current.areaKeys,
  })
}

/** Restores a thread's remembered selection among surviving tabs when arriving with an open panel. */
export function restoreThreadCompanionFocus(state = {}, saved = null, { returningKeys = [], preserveActiveKey = false } = {}) {
  const current = normalizeDockState(state)
  if (!current.activeKey || !saved || typeof saved !== 'object') return current
  const returningSet = new Set(returningKeys)
  const returningAreas = new Set(current.views.filter((view) => returningSet.has(view.key)).map((view) => view.area))
  const areaKeys = { ...current.areaKeys }
  for (const area of [CHAT_COMPANION_AREA_TOP, CHAT_COMPANION_AREA_BOTTOM]) {
    const remembered = String(saved.areaKeys?.[area] || '').trim()
    if (!returningAreas.has(area) && remembered && current.views.some((view) => view.key === remembered && view.area === area)) {
      areaKeys[area] = remembered
    }
  }
  const rememberedActive = String(saved.activeKey || '').trim()
  const activeKey = !preserveActiveKey && rememberedActive && current.views.some((view) => view.key === rememberedActive)
    ? rememberedActive
    : current.activeKey
  return settleDockAreas({ views: current.views, activeKey, areaKeys })
}

function isThreadOwnedView(view) {
  return view.sourceKind === 'managed_plan' || view.type === CHAT_COMPANION_PREVIEW || view.type === CHAT_COMPANION_CHANGES
    || view.type === CHAT_COMPANION_NOTES || view.type === CHAT_COMPANION_TERMINAL
}

/** Views owned by a thread (managed plans, the website preview, Changes, Notes, Terminal) leave the panel when another thread is shown. */
export function filterChatCompanionViewsForThread(state = {}, activeThreadId = '') {
  const threadId = String(activeThreadId || '').trim()
  return filterChatCompanionViews(state, (view) => !isThreadOwnedView(view) || view.threadId === threadId)
}

function ownedByThread(view, threadId) {
  return isThreadOwnedView(view) && view.threadId === threadId
}

/**
 * Moving from one thread to another: the views the old thread owns (its browser, its plans) are
 * parked rather than dropped, and the new thread gets its own parked views back, shown again
 * when they were shown as it was left. Returns the dock and the parked views by thread id.
 */
export function switchChatCompanionThread(state = {}, { from = '', to = '', parked = {} } = {}) {
  const current = normalizeDockState(state)
  const leaving = String(from || '').trim()
  const arriving = String(to || '').trim()
  const nextParked = { ...parked }
  const owned = leaving && leaving !== arriving ? current.views.filter((view) => ownedByThread(view, leaving)) : []
  if (owned.length > 0) {
    nextParked[leaving] = {
      views: owned,
      shown: owned.filter((view) => isChatCompanionViewVisible(current, view.key)).map((view) => view.key),
      activeKey: owned.some((view) => view.key === current.activeKey) ? current.activeKey : '',
    }
  }
  let dock = filterChatCompanionViewsForThread(current, arriving)
  const returning = nextParked[arriving]
  delete nextParked[arriving]
  if (!returning) return { dock, parked: nextParked }
  const focused = dock.activeKey
  // Restore top-area views before bottom-area views so settleDockAreas preserves splits even
  // when a thread owns every open tab and the dock was temporarily empty during the switch.
  const orderedReturning = [...returning.views].sort((a, b) => (
    (normalizeArea(a.area) === CHAT_COMPANION_AREA_BOTTOM ? 1 : 0)
    - (normalizeArea(b.area) === CHAT_COMPANION_AREA_BOTTOM ? 1 : 0)
  ))
  for (const view of orderedReturning) {
    if (dock.views.some((entry) => entry.key === view.key)) continue
    const wasShown = returning.shown.includes(view.key)
    if (wasShown && (opensOnTop(view.type) || !view.area)) {
      dock = openChatCompanionView(dock, view)
      continue
    }
    const targetArea = view.area ? normalizeArea(view.area) : CHAT_COMPANION_AREA_TOP
    const restored = { ...view, area: targetArea }
    const areaKeys = wasShown ? { ...dock.areaKeys, [targetArea]: restored.key } : dock.areaKeys
    // Let a returning shown tab claim its area inside settleDockAreas before restoring final focus.
    const activeKey = wasShown ? restored.key : dock.activeKey
    dock = settleDockAreas({ views: [...dock.views, restored], activeKey, areaKeys })
  }
  if (returning.shown.length === 0) return { dock: settleDockAreas({ ...dock, activeKey: focused }), parked: nextParked }
  // Focus goes where it was in that thread: on its own view, else on what has it now.
  const activeKey = returning.activeKey || focused || dock.activeKey
  return { dock: settleDockAreas({ ...dock, activeKey }), parked: nextParked }
}

function resolveOpenArea(current, view) {
  if (opensOnTop(view.type)) return CHAT_COMPANION_AREA_TOP
  if (opensBelow(view.type) && current.views.length > 0) return CHAT_COMPANION_AREA_BOTTOM
  const focused = current.views.find((entry) => entry.key === current.activeKey)
  const area = focused?.area || CHAT_COMPANION_AREA_TOP
  const shown = current.views.find((entry) => entry.key === current.areaKeys[area])
  return shown && opensOnTop(shown.type) ? otherArea(area) : area
}

export function openChatCompanionView(state = {}, requestedView = null, options = {}) {
  const current = normalizeDockState(state)
  const view = normalizeView(requestedView)
  if (!view) return current
  if (current.views.some((entry) => entry.key === view.key)) {
    const views = current.views.map((entry) => (entry.key === view.key ? { ...entry, ...view, area: entry.area } : entry))
    return settleDockAreas({ views, activeKey: view.key, areaKeys: current.areaKeys })
  }

  // A thread's browser pages stay together in one area, like tabs of one browser.
  const sibling = view.type === CHAT_COMPANION_PREVIEW ? current.views.find((entry) => entry.type === view.type && entry.threadId === view.threadId) : null
  const area = sibling?.area || resolveOpenArea(current, view)
  let views = [...current.views, { ...view, area }]
  let areaKeys = current.areaKeys
  if (!sibling && opensOnTop(view.type) && viewsInArea(current.views, CHAT_COMPANION_AREA_TOP).length > 0) {
    // The new view takes the top area; what was there moves below and stays in view.
    views = views.map((entry) => (
      entry.key !== view.key && entry.area === CHAT_COMPANION_AREA_TOP ? { ...entry, area: CHAT_COMPANION_AREA_BOTTOM } : entry
    ))
    areaKeys = { [CHAT_COMPANION_AREA_TOP]: view.key, [CHAT_COMPANION_AREA_BOTTOM]: current.areaKeys[CHAT_COMPANION_AREA_TOP] }
  }
  if (view.type === CHAT_COMPANION_DOCUMENT) {
    const maxDocuments = Math.max(1, Number(options?.maxDocuments || MAX_OPEN_DOCUMENT_COMPANIONS) || MAX_OPEN_DOCUMENT_COMPANIONS)
    const documents = views.filter((entry) => entry.type === CHAT_COMPANION_DOCUMENT)
    if (documents.length > maxDocuments) {
      const evictedKey = documents[0].key
      views = views.filter((entry) => entry.key !== evictedKey)
    }
  }
  return settleDockAreas({ views, activeKey: view.key, areaKeys })
}

export function activateChatCompanionView(state = {}, viewKey = '') {
  const current = normalizeDockState(state)
  const requested = String(viewKey || '').trim()
  return current.views.some((view) => view.key === requested)
    ? settleDockAreas({ ...current, activeKey: requested })
    : current
}

/** Reorders a tab within its own area; the index counts that area's tabs only. */
export function moveChatCompanionView(state = {}, viewKey = '', targetIndex = 0) {
  const current = normalizeDockState(state)
  const requested = String(viewKey || '').trim()
  const view = current.views.find((entry) => entry.key === requested)
  const requestedIndex = Number(targetIndex)
  if (!view || !Number.isFinite(requestedIndex)) return current
  const inArea = viewsInArea(current.views, view.area)
  const currentIndex = inArea.indexOf(view)
  const nextIndex = Math.max(0, Math.min(inArea.length - 1, Math.round(requestedIndex)))
  if (nextIndex === currentIndex) return current
  const reordered = [...inArea]
  reordered.splice(currentIndex, 1)
  reordered.splice(nextIndex, 0, view)
  const views = view.area === CHAT_COMPANION_AREA_TOP
    ? [...reordered, ...viewsInArea(current.views, CHAT_COMPANION_AREA_BOTTOM)]
    : [...viewsInArea(current.views, CHAT_COMPANION_AREA_TOP), ...reordered]
  return { ...current, views }
}

/** Moves a tab to the other area (splitting the panel) or reorders it within its own. */
export function moveChatCompanionViewToArea(state = {}, viewKey = '', area = '', targetIndex = Number.POSITIVE_INFINITY) {
  const current = normalizeDockState(state)
  const target = normalizeArea(area)
  const view = current.views.find((entry) => entry.key === String(viewKey || '').trim())
  if (!view) return current
  if (view.area === target) {
    return Number.isFinite(Number(targetIndex)) ? moveChatCompanionView(current, view.key, targetIndex) : current
  }
  const sourceViews = viewsInArea(current.views, view.area)
  // A thread's browser pages move together: one browser shows one page at a time, so its pages
  // never sit in both areas at once.
  const group = view.type === CHAT_COMPANION_PREVIEW
    ? sourceViews.filter((entry) => entry.type === view.type && entry.threadId === view.threadId)
    : [view]
  const moving = new Set(group.map((entry) => entry.key))
  const remaining = sourceViews.filter((entry) => !moving.has(entry.key))
  const destination = viewsInArea(current.views, target)
  // A lone view has nowhere to go: the panel already shows it whole.
  if (remaining.length === 0 && destination.length === 0) return current
  const index = Math.max(0, Math.min(destination.length, Math.round(Number(targetIndex)) || 0))
  const nextDestination = [...destination]
  nextDestination.splice(index, 0, ...group.map((entry) => ({ ...entry, area: target })))
  const sourceIndex = sourceViews.indexOf(group[0])
  const sourceKey = moving.has(current.areaKeys[view.area])
    ? remaining[Math.max(0, sourceIndex - 1)]?.key || ''
    : current.areaKeys[view.area]
  return settleDockAreas({
    views: target === CHAT_COMPANION_AREA_TOP ? [...nextDestination, ...remaining] : [...remaining, ...nextDestination],
    activeKey: view.key,
    areaKeys: { [view.area]: sourceKey, [target]: view.key },
  })
}

export function closeChatCompanionView(state = {}, viewKey = '') {
  const current = normalizeDockState(state)
  const requested = String(viewKey || current.activeKey || '').trim()
  const closing = current.views.find((view) => view.key === requested)
  if (!closing) return current
  const inArea = viewsInArea(current.views, closing.area)
  const index = inArea.indexOf(closing)
  const remaining = inArea.filter((view) => view.key !== requested)
  const views = current.views.filter((view) => view.key !== requested)
  const originViewKey = String(closing.originViewKey || '').trim()
  const origin = views.find((view) => view.key === originViewKey) || null
  const areaKeys = { ...current.areaKeys }
  if (areaKeys[closing.area] === requested) {
    areaKeys[closing.area] = origin?.area === closing.area
      ? origin.key
      : remaining[Math.min(index - 1, remaining.length - 1)]?.key || remaining[0]?.key || ''
  }
  const activeKey = current.activeKey !== requested
    ? current.activeKey
    : origin?.key || areaKeys[closing.area] || areaKeys[otherArea(closing.area)] || ''
  return settleDockAreas({ views, activeKey, areaKeys })
}

/** Hiding the panel: it goes away and keeps its tabs, the tab each area shows and its split. */
export function hideChatCompanionDock(state = {}) {
  const current = normalizeDockState(state)
  return current.activeKey ? { ...current, activeKey: '' } : current
}

/** Showing the panel again: it comes back as it was, focused where it was when still open. */
export function showChatCompanionDock(state = {}, focusKey = '') {
  const current = normalizeDockState(state)
  if (current.activeKey || current.views.length === 0) return current
  const requested = String(focusKey || '').trim()
  const activeKey = current.views.some((view) => view.key === requested)
    ? requested
    : current.areaKeys[CHAT_COMPANION_AREA_TOP] || current.views[0].key
  return settleDockAreas({ ...current, activeKey })
}

/** The view for Git, Agents or Commands; null for any other type. */
export function createSingletonChatCompanionView(type = '') {
  const target = clean(type)
  return isSingletonChatCompanion(target) ? { key: target, type: target, label: SINGLETON_LABELS[target] } : null
}

/** True when the shown thread is `threadId` and the panel shows its terminal (reads the app store's state). */
export function isChatCompanionTerminalShown(appState = {}, threadId = '') {
  const view = createTerminalCompanionView({ threadId })
  if (!view || view.threadId !== String(appState?.activeThreadId || '').trim()) return false
  return isChatCompanionViewVisible({ activeKey: appState?.activeChatCompanion, areaKeys: appState?.chatCompanionAreaKeys }, view.key)
}

const EMPTY_PARKED_ENTRY = Object.freeze({ views: [], shown: [], activeKey: '' })

/**
 * A thread that is not shown keeps a view it was given parked as shown, so the view is there
 * when the thread is shown (a shell an agent opened in the background, say).
 */
export function parkChatCompanionView(parked = {}, requestedView = null) {
  const view = normalizeView(requestedView)
  const threadId = String(view?.threadId || '').trim()
  if (!view || !threadId) return parked
  const entry = parked?.[threadId] || EMPTY_PARKED_ENTRY
  if (entry.views.some((item) => item.key === view.key) && entry.shown.includes(view.key)) return parked
  return {
    ...parked,
    [threadId]: {
      views: entry.views.some((item) => item.key === view.key) ? entry.views : [...entry.views, view],
      shown: entry.shown.includes(view.key) ? entry.shown : [...entry.shown, view.key],
      activeKey: entry.activeKey || view.key,
    },
  }
}

/** Takes a view out of a thread's parked views; the thread no longer brings it back. */
export function unparkChatCompanionView(parked = {}, threadId = '', viewKey = '') {
  const id = String(threadId || '').trim()
  const key = String(viewKey || '').trim()
  const entry = parked?.[id]
  if (!entry || !entry.views.some((item) => item.key === key)) return parked
  const views = entry.views.filter((item) => item.key !== key)
  const next = { ...parked }
  if (views.length === 0) {
    delete next[id]
    return next
  }
  next[id] = {
    views,
    shown: entry.shown.filter((item) => item !== key),
    activeKey: entry.activeKey === key ? '' : entry.activeKey,
  }
  return next
}

export function shouldShowAgentCompanionTrigger(status = null, activeCompanion = '') {
  return status?.visible === true || normalizeChatCompanion(activeCompanion) === CHAT_COMPANION_AGENTS
}

export function shouldCloseAgentCompanionOnThreadChange({
  ownerThreadId = '',
  activeThreadId = '',
  hasActiveAgents = false,
} = {}) {
  const owner = String(ownerThreadId || '').trim()
  const active = String(activeThreadId || '').trim()
  return Boolean(owner) && owner !== active && hasActiveAgents !== true
}

/** Trigger copy for a canonical companion status; attention outranks a plain completed count. */
export function formatAgentCompanionLabel(t, status = null) {
  const activeCount = Number(status?.activeCount || 0)
  if (activeCount > 0) {
    return t('core:agentTrigger.active', {
      count: activeCount,
      defaultValue: 'Agents · {{count}} active',
    })
  }
  if (status?.attentionStatus === 'approval_required') {
    return t('core:agentTrigger.approval', { defaultValue: 'Agents · needs approval' })
  }
  const failedCount = Number(status?.failedCount || 0)
  if (failedCount > 0) {
    return t('core:agentTrigger.failed', {
      count: failedCount,
      defaultValue: 'Agents · {{count}} failed',
    })
  }
  const cutOffCount = Number(status?.cutOffCount || 0)
  if (cutOffCount > 0) {
    return t('core:agentTrigger.cutOff', {
      count: cutOffCount,
      defaultValue: 'Agents · {{count}} cut off',
    })
  }
  return t('core:agentTrigger.idle', { defaultValue: 'Agents' })
}
