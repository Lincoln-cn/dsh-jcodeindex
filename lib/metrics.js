/**
 * Local-only, metadata-only adoption metrics for JCodeIndex.
 *
 * Nothing here uses the network or stores source code / file contents. Only
 * bounded counters, short enum-like names and timestamps are persisted, in a
 * single JSON file under DSH_HOME. The store is disabled by `enabled:false`;
 * a disabled store records nothing and never writes the file.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { FACADE_TOOLS, normalizeFacadeName } from './proactive.js'

export const METRICS_SCHEMA_VERSION = 1
export const MAX_METRICS_SESSIONS = 200
export const MAX_METRIC_COUNT = 1_000_000_000_000
export const HINT_CONVERSION_WINDOW = 3
export const ADOPTION_WINDOW = 3
export const SUMMARY_DRILLDOWN_WINDOW = 3
export const MAX_PENDING_VERIFY = 12
export const MAX_PENDING_PER_AGENT = 200
export const MAX_EVIDENCE_FILES = 20
export const MAX_TOOL_NAME_LENGTH = 64
export const MAX_HINT_BUCKETS = 128

const SESSION_KEY = /^s-[0-9a-f]{12}$/
const FACADE_NAMES = new Set(FACADE_TOOLS)
const HINT_TRIGGERS = new Set(['grep', 'read', 'unknown'])
const HINT_REASON = /^[a-z][a-z0-9_]{0,31}$/
const VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,39}$/
// 只有本来就不产出证据的调用（状态/健康类 facade）从 noEvidence 里排除。
const FACADE_INFO_ONLY = new Set(['jcode_index'])
// 原生编辑类与 shell 类工具名（小写、去掉 mcp 前缀）；用于「证据被使用」的 edit / verify 信号。
const NATIVE_EDIT_TOOLS = new Set([
  'edit', 'write', 'apply_patch', 'multi_edit', 'notebook_edit', 'str_replace_editor',
  'write_file', 'edit_file', 'create_file', 'replace_in_file', 'insert_edit_into_file', 'file_edit', 'file_write',
])
const NATIVE_SHELL_TOOLS = new Set([
  'pwsh', 'powershell', 'bash', 'sh', 'zsh', 'fish', 'cmd', 'shell', 'terminal', 'exec', 'exec_command',
  'run_command', 'shell_command', 'wsl', 'command',
])

/** Wilson 95% score interval for a binomial proportion; null when the denominator is 0. */
export function wilsonInterval(successes, total, z = 1.96) {
  const n = Number(total)
  const k = Number(successes)
  if (!Number.isFinite(n) || n <= 0 || !Number.isFinite(k) || k < 0) return null
  const p = Math.min(1, k / n)
  const z2 = z * z
  const denom = 1 + z2 / n
  const centre = (p + z2 / (2 * n)) / denom
  const margin = (z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / denom
  return [Math.max(0, centre - margin), Math.min(1, centre + margin)]
}
/** Tools exposed only when JCodeIndex runs in full profile (still jcode calls; no brief evidence envelope). */
export const FULL_PROFILE_TOOLS = Object.freeze([
  'list_modules', 'find_symbol', 'find_references', 'get_call_graph', 'search_code', 'get_file_info', 'search_config',
  'find_dependencies', 'health', 'find_implementations', 'find_overrides', 'find_usages', 'find_annotations',
  'find_by_annotation', 'find_api_routes', 'find_route', 'get_type_hierarchy', 'get_bean_dependencies',
  'get_bean_dependents', 'find_bean_sources', 'find_config_bindings', 'find_conditional_beans', 'trace_config_key',
  'audit_config_tree', 'complexity_report', 'detect_dead_code', 'find_circular_deps', 'find_related_tests', 'reindex',
  'index_status', 'search_symbols', 'get_code_metrics',
])
const FULL_PROFILE_NAMES = new Set(FULL_PROFILE_TOOLS)

/** Count facade and full-profile tools as jcode calls; foreign MCP tools (different server segment) stay ignored. */
export function normalizeJcodeCountName(raw) {
  const name = String(raw ?? '')
  if (!name) return null
  const parts = name.split('__')
  if (parts.length > 1 && parts[parts.length - 2] !== 'jcodeindex') return null
  const short = parts[parts.length - 1]
  return FACADE_NAMES.has(short) || FULL_PROFILE_NAMES.has(short) ? short : null
}

function bump(value) {
  const n = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
  return Math.min(MAX_METRIC_COUNT, n + 1)
}

function add(value, delta) {
  const n = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
  const d = Number.isFinite(delta) && delta > 0 ? Math.floor(delta) : 0
  return Math.min(MAX_METRIC_COUNT, n + d)
}

function cleanCount(value) {
  return Number.isFinite(value) && value > 0 ? Math.min(MAX_METRIC_COUNT, Math.floor(value)) : 0
}

function emptyAudits() {
  return { reportsGenerated: 0, reportsOpened: 0, auditsCompleted: 0, auditsFailed: 0 }
}

function emptySession(key, now) {
  return {
    session: key,
    firstSeenAt: now,
    lastSeenAt: now,
    toolProfile: 'core',
    toolLoading: 'eager',
    jcodeCalls: 0,
    jcodeTools: {},
    /** UTF-8 byte length of model-visible jcode tool result text (never the content itself). */
    jcodeBytes: 0,
    jcodeBytesByTool: {},
    summaryOnlyCalls: 0,
    native: { grep: 0, read: 0 },
    nativeFollowup: { grep: 0, read: 0 },
    hintsShown: 0,
    hintsConverted: 0,
    /** Bounded buckets: `triggerTool:facade:reason` -> { shown, converted }. */
    hintsByType: {},
    facadeCalls: 0,
    facadeErrors: 0,
    /** facadeErrors 的细分：参数错误（含 -32602 / IllegalArgumentException / PROJECT_REQUIRED）、服务端错误、超时。 */
    facadeParamErrors: 0,
    facadeServerErrors: 0,
    facadeTimeouts: 0,
    facadeNoEvidenceCalls: 0,
    /** Per-facade breakdown (A4): audit shows up as the dominant no-evidence caller. */
    facadeCallsByFacade: {},
    facadeNoEvidenceByFacade: {},
    /** jcode_index 这类只回状态/健康、本来就不带证据的 facade 调用。 */
    facadeInfoCalls: 0,
    summaryOnlyFacadeCalls: 0,
    summaryOnlyDrilldowns: 0,
    adoptionEligible: 0,
    adoptionAdopted: 0,
    adoptionEdited: 0,
    adoptionVerifyRun: 0,
    adoptionUsed: 0,
    /** 插件版本：会话首末次观测到的版本，用于识别跨版本混合聚合。 */
    firstVersion: '',
    lastVersion: '',
  }
}

/** Stable, non-reversible session label; raw session ids and agent ids stay in memory only. */
export function sessionMetricKey(sessionId) {
  return `s-${createHash('sha256').update(String(sessionId)).digest('hex').slice(0, 12)}`
}

function sanitizeAudits(raw) {
  const audits = emptyAudits()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return audits
  for (const key of Object.keys(audits)) audits[key] = cleanCount(raw[key])
  return audits
}

function validHintBucketKey(key) {
  const parts = String(key).split(':')
  return parts.length === 3 && HINT_TRIGGERS.has(parts[0]) && FACADE_NAMES.has(parts[1])
    && (parts[2] === 'unknown' || HINT_REASON.test(parts[2]))
}

function sanitizeHintBuckets(raw, limits = {}) {
  const out = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  let remainingShown = cleanCount(limits.hintsShown)
  let remainingConverted = cleanCount(limits.hintsConverted)
  let count = 0
  for (const [key, value] of Object.entries(raw)) {
    if (count >= MAX_HINT_BUCKETS) break
    if (!validHintBucketKey(key) || !value || typeof value !== 'object' || Array.isArray(value)) continue
    let shown = cleanCount(value.shown)
    if (remainingShown != null) shown = Math.min(shown, remainingShown)
    if (shown <= 0) continue
    let converted = Math.min(shown, cleanCount(value.converted))
    if (remainingConverted != null) converted = Math.min(converted, remainingConverted)
    out[key] = { shown, converted }
    if (remainingShown != null) remainingShown -= shown
    if (remainingConverted != null) remainingConverted -= converted
    count += 1
  }
  return out
}

/** Stable bounded metadata key; never includes arguments, paths or source text. */
export function hintTypeKey(facade, meta = {}) {
  const trigger = shortToolName(meta.triggerTool)
  const normalizedTrigger = HINT_TRIGGERS.has(trigger) && trigger !== 'unknown' ? trigger : 'unknown'
  const reason = typeof meta.reason === 'string' ? meta.reason.trim().toLowerCase() : ''
  const normalizedReason = HINT_REASON.test(reason) ? reason : 'unknown'
  return `${normalizedTrigger}:${facade}:${normalizedReason}`
}

function copyHintBuckets(raw) {
  const out = {}
  for (const [key, value] of Object.entries(raw || {})) out[key] = { shown: value.shown, converted: value.converted }
  return out
}

function sanitizeSession(raw, fallbackNow) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !SESSION_KEY.test(String(raw.session))) return null
  const session = emptySession(raw.session, Number.isFinite(raw.firstSeenAt) ? raw.firstSeenAt : fallbackNow)
  session.lastSeenAt = Number.isFinite(raw.lastSeenAt) ? raw.lastSeenAt : session.firstSeenAt
  if (raw.toolProfile === 'core' || raw.toolProfile === 'full') session.toolProfile = raw.toolProfile
  if (raw.toolLoading === 'eager' || raw.toolLoading === 'on-demand') session.toolLoading = raw.toolLoading
  session.jcodeCalls = cleanCount(raw.jcodeCalls)
  if (raw.jcodeTools && typeof raw.jcodeTools === 'object' && !Array.isArray(raw.jcodeTools)) {
    for (const name of Object.keys(raw.jcodeTools)) {
      if (FACADE_NAMES.has(name) || FULL_PROFILE_NAMES.has(name)) session.jcodeTools[name] = cleanCount(raw.jcodeTools[name])
    }
  }
  session.jcodeBytes = cleanCount(raw.jcodeBytes)
  if (raw.jcodeBytesByTool && typeof raw.jcodeBytesByTool === 'object' && !Array.isArray(raw.jcodeBytesByTool)) {
    for (const name of Object.keys(raw.jcodeBytesByTool)) {
      if (FACADE_NAMES.has(name) || FULL_PROFILE_NAMES.has(name)) session.jcodeBytesByTool[name] = cleanCount(raw.jcodeBytesByTool[name])
    }
  }
  session.summaryOnlyCalls = cleanCount(raw.summaryOnlyCalls)
  if (raw.native && typeof raw.native === 'object') {
    session.native.grep = cleanCount(raw.native.grep)
    session.native.read = cleanCount(raw.native.read)
  }
  if (raw.nativeFollowup && typeof raw.nativeFollowup === 'object') {
    session.nativeFollowup.grep = Math.min(session.native.grep, cleanCount(raw.nativeFollowup.grep))
    session.nativeFollowup.read = Math.min(session.native.read, cleanCount(raw.nativeFollowup.read))
  }
  session.hintsShown = cleanCount(raw.hintsShown)
  session.hintsConverted = Math.min(session.hintsShown, cleanCount(raw.hintsConverted))
  session.hintsByType = sanitizeHintBuckets(raw.hintsByType, session)
  session.facadeCalls = cleanCount(raw.facadeCalls)
  session.facadeErrors = cleanCount(raw.facadeErrors)
  session.facadeParamErrors = cleanCount(raw.facadeParamErrors)
  session.facadeServerErrors = cleanCount(raw.facadeServerErrors)
  session.facadeTimeouts = cleanCount(raw.facadeTimeouts)
  session.facadeNoEvidenceCalls = cleanCount(raw.facadeNoEvidenceCalls)
  session.adoptionEligible = cleanCount(raw.adoptionEligible)
  session.adoptionAdopted = Math.min(session.adoptionEligible, cleanCount(raw.adoptionAdopted))
  session.adoptionEdited = Math.min(session.adoptionEligible, cleanCount(raw.adoptionEdited))
  session.adoptionVerifyRun = Math.min(session.adoptionEligible, cleanCount(raw.adoptionVerifyRun))
  session.adoptionUsed = Math.min(
    session.adoptionEligible,
    Math.max(cleanCount(raw.adoptionUsed), session.adoptionAdopted, session.adoptionEdited, session.adoptionVerifyRun),
  )
  session.facadeInfoCalls = cleanCount(raw.facadeInfoCalls)
  session.summaryOnlyFacadeCalls = cleanCount(raw.summaryOnlyFacadeCalls)
  session.summaryOnlyDrilldowns = Math.min(session.summaryOnlyFacadeCalls, cleanCount(raw.summaryOnlyDrilldowns))
  session.firstVersion = cleanVersion(raw.firstVersion)
  session.lastVersion = cleanVersion(raw.lastVersion)
  if (!session.firstVersion && session.lastVersion) session.firstVersion = session.lastVersion
  if (!session.lastVersion && session.firstVersion) session.lastVersion = session.firstVersion
  session.facadeCallsByFacade = sanitizeFacadeCounts(raw.facadeCallsByFacade)
  session.facadeNoEvidenceByFacade = sanitizeFacadeCounts(raw.facadeNoEvidenceByFacade)
  return session
}

function cleanVersion(raw) {
  const value = typeof raw === 'string' ? raw.trim() : ''
  return VERSION_PATTERN.test(value) ? value : ''
}

function sanitizeFacadeCounts(raw) {
  const out = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const name of Object.keys(raw)) {
    if (!FACADE_NAMES.has(name)) continue
    const count = cleanCount(raw[name])
    if (count > 0) out[name] = count
  }
  return out
}

function shortToolName(raw) {
  const name = String(raw ?? '')
  const parts = name.split('__')
  return parts.length > 1 ? parts[parts.length - 1] : name
}

function isNativeReadName(raw) {
  const name = String(raw ?? '')
  if (name.startsWith('mcp__') || name.includes('__jcodeindex__')) return false
  return shortToolName(name) === 'read'
}

function isNativeGrepName(raw) {
  const name = String(raw ?? '')
  if (name.startsWith('mcp__') || name.includes('__jcodeindex__')) return false
  return shortToolName(name) === 'grep'
}

/** 小写后的非 MCP 工具短名；MCP 工具返回空串。 */
function nativeShortName(raw) {
  const name = String(raw ?? '')
  if (name.startsWith('mcp__') || name.includes('__jcodeindex__')) return ''
  return shortToolName(name).toLowerCase()
}

function isNativeEditName(raw) {
  return NATIVE_EDIT_TOOLS.has(nativeShortName(raw))
}

function isNativeShellName(raw) {
  return NATIVE_SHELL_TOOLS.has(nativeShortName(raw))
}

function isErrorResult(result) {
  return Boolean(result && typeof result === 'object' && (result.isError === true || result.error))
}

const FACADE_PARAM_ERROR_TEXT = /PROJECT_REQUIRED|IllegalArgumentException|InvalidArgumentException|Invalid params|missing (?:required )?(?:argument|parameter|field|project)|(?:invalid|unknown|unsupported|missing|required)\s+(?:argument|parameter|arguments|params)\b|参数(?:错误|无效|缺失|不合法)|缺少.{0,12}(?:参数|项目)|必须提供/i
const FACADE_TIMEOUT_TEXT = /\b(?:timeout|timed out|ETIMEDOUT|TimeoutError|AbortError)\b|超时/i
const FACADE_SERVER_ERROR_TEXT = /Internal error|Tool execution failed|NullPointerException|RuntimeException|IllegalStateException|\b(?:Error|Exception):/i

/**
 * 把一次 facade 错误结果归类为 'param' | 'server' | 'timeout' | 'unknown'。
 * - 参数错误：JSON-RPC -32602、Invalid params，以及核心旧式返回里的 PROJECT_REQUIRED / IllegalArgumentException（即使外层包着 -32603）。
 * - 超时：超时文本（不依赖 -32603 等错误码，因为传输层错误没有 JSON-RPC 码）。
 * - 服务端错误：JSON-RPC -32603 以及其他明确的内部错误文本。
 * - unknown：无法判定的错误，只计入 facadeErrors 总量。
 */
export function classifyFacadeError(result) {
  if (!isErrorResult(result)) return null
  const texts = []
  const codes = []
  const seen = new WeakSet()
  const addCode = (value) => {
    if (typeof value === 'number' && Number.isFinite(value)) codes.push(value)
    else if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) codes.push(Number(value.trim()))
  }
  const visit = (value, depth) => {
    if (value === null || value === undefined || depth > 5) return
    if (typeof value === 'string') {
      const trimmed = value.trim()
      if ((trimmed.startsWith('{') || trimmed.startsWith('[')) && trimmed.length <= 200_000) {
        try { visit(JSON.parse(trimmed), depth + 1); return } catch { /* plain text */ }
      }
      texts.push(value)
      return
    }
    if (typeof value !== 'object') return
    if (seen.has(value)) return
    seen.add(value)
    if (Array.isArray(value)) {
      for (const item of value.slice(0, 50)) visit(item, depth + 1)
      return
    }
    addCode(value.code)
    addCode(value.errorCode)
    addCode(value.error_code)
    addCode(value.jsonrpcCode)
    for (const key of ['error', 'message', 'text', 'content', 'value', 'structuredContent', 'structured_content', 'data', 'detail', 'details', 'reason']) {
      if (key in value) visit(value[key], depth + 1)
    }
  }
  visit(result, 0)
  const text = texts.join('\n').slice(0, 20_000)
  if (codes.includes(-32602) || /-32602\b/.test(text) || /Invalid params/i.test(text)) return 'param'
  if (FACADE_TIMEOUT_TEXT.test(text)) return 'timeout'
  if (FACADE_PARAM_ERROR_TEXT.test(text)) return 'param'
  if (codes.includes(-32603) || /-32603\b/.test(text) || FACADE_SERVER_ERROR_TEXT.test(text)) return 'server'
  return 'unknown'
}

/** Extract only file paths from brief envelope evidence; never copies lines or source text. */
export function extractEvidenceFiles(value) {
  let payload = value
  if (typeof payload === 'string') {
    const trimmed = payload.trim()
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return []
    try { payload = JSON.parse(trimmed) } catch { return [] }
  }
  if (!payload || typeof payload !== 'object') return []
  // DSH 的 MCP 适配层把工具结果规范化为 `{ content, structuredContent? }`；
  // facade 的 brief JSON 在 text content 里（部分服务可能直接给 structuredContent）。
  // 先解包这里，否则真实会话里 evidence 文件永远提取不到，adoptionEligible 恒为 0。
  if (!Array.isArray(payload.evidence)) {
    const candidates = []
    if (payload.structuredContent && typeof payload.structuredContent === 'object') candidates.push(payload.structuredContent)
    if (Array.isArray(payload.content)) {
      for (const block of payload.content) {
        if (block && block.type === 'text' && typeof block.text === 'string') candidates.push(block.text)
      }
    }
    for (const candidate of candidates) {
      const files = extractEvidenceFiles(candidate)
      if (files.length > 0) return files
    }
    return []
  }
  const evidence = Array.isArray(payload.evidence) ? payload.evidence : []
  const files = []
  const seen = new Set()
  for (const item of evidence) {
    const file = item && typeof item.file === 'string' ? item.file.trim() : ''
    if (!file) continue
    const bounded = file.slice(0, 1024)
    if (seen.has(bounded)) continue
    seen.add(bounded)
    files.push(bounded)
    if (files.length >= MAX_EVIDENCE_FILES) break
  }
  return files
}

/** Unwrap a DSH tool result ({ value } / { content:[{type:'text'}] } / structuredContent) to its JSON payload. */
function unwrapFacadePayload(value) {
  let payload = value
  if (typeof payload === 'string') {
    const trimmed = payload.trim()
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null
    try { payload = JSON.parse(trimmed) } catch { return null }
  }
  if (!payload || typeof payload !== 'object') return null
  if (Array.isArray(payload.evidence) || Array.isArray(payload.verify) || Array.isArray(payload.verify_commands)) return payload
  const candidates = []
  if (payload.value !== undefined) candidates.push(payload.value)
  if (payload.structuredContent && typeof payload.structuredContent === 'object') candidates.push(payload.structuredContent)
  if (Array.isArray(payload.content)) {
    for (const block of payload.content) {
      if (block && block.type === 'text' && typeof block.text === 'string') candidates.push(block.text)
    }
  }
  for (const candidate of candidates) {
    const inner = unwrapFacadePayload(candidate)
    if (inner) return inner
  }
  return payload
}

/** Bounded verify commands from a facade envelope (`verify` array or legacy `verify_commands`). */
export function extractVerifyCommands(value) {
  const payload = unwrapFacadePayload(value)
  const out = []
  if (!payload) return out
  const seen = new Set()
  for (const key of ['verify', 'verify_commands']) {
    const list = Array.isArray(payload[key]) ? payload[key] : []
    for (const item of list) {
      const raw = typeof item === 'string' ? item : (item && typeof item.command === 'string' ? item.command : '')
      const command = raw.replace(/\s+/g, ' ').trim()
      if (command.length < 4 || command.length > 400 || seen.has(command)) continue
      seen.add(command)
      out.push(command)
      if (out.length >= MAX_PENDING_VERIFY) return out
    }
  }
  return out
}

/** File paths named by an apply_patch-style patch body. */
function patchPaths(text) {
  const out = []
  if (typeof text !== 'string' || !text) return out
  const patterns = [/^\*\*\* (?:Update|Add|Delete) File: (.+)$/gm, /^\+\+\+ (?:b\/)?(.+)$/gm, /^diff --git a\/\S+ b\/(.+)$/gm]
  for (const pattern of patterns) {
    let match
    while ((match = pattern.exec(text)) !== null) {
      const candidate = match[1].trim().replace(/^"|"$/g, '')
      if (candidate && candidate !== '/dev/null') out.push(candidate)
      if (out.length >= MAX_EVIDENCE_FILES) return out
    }
  }
  return out
}

/** File paths an edit/write/patch-style native tool call touches. */
function editedPathsOf(args) {
  const out = []
  if (typeof args === 'string') {
    const trimmed = args.trim()
    if (!trimmed) return out
    const parsed = patchPaths(args)
    if (parsed.length > 0) return parsed
    return trimmed.includes('\n') || trimmed.length > 1024 ? [] : [trimmed]
  }
  if (!args || typeof args !== 'object') return out
  for (const key of ['file_path', 'filePath', 'path', 'file', 'target_file', 'target', 'filename']) {
    const v = args[key]
    if (typeof v === 'string' && v.trim()) out.push(v.trim())
  }
  for (const key of ['input', 'patch', 'patch_text', 'patchText', 'diff']) {
    if (typeof args[key] === 'string') out.push(...patchPaths(args[key]))
  }
  for (const key of ['edits', 'files', 'changes']) {
    if (!Array.isArray(args[key])) continue
    for (const entry of args[key].slice(0, MAX_EVIDENCE_FILES)) {
      if (typeof entry === 'string' && entry.trim()) out.push(entry.trim())
      else if (entry && typeof entry === 'object') {
        const candidate = entry.file_path ?? entry.filePath ?? entry.path ?? entry.file
        if (typeof candidate === 'string' && candidate.trim()) out.push(candidate.trim())
      }
    }
  }
  return out.slice(0, MAX_EVIDENCE_FILES * 2)
}

/** Shell command text of a shell-style native tool call. */
function shellCommandOf(args) {
  if (typeof args === 'string') return args
  if (!args || typeof args !== 'object') return ''
  for (const key of ['command', 'cmd', 'script', 'command_line', 'commandLine', 'input']) {
    if (typeof args[key] === 'string') return args[key]
  }
  return ''
}

/** Normalize a path for equality only (not persisted): resolve relative-to-root and case-fold drive paths. */
export function comparableMetricPath(file, root) {
  let value = String(file ?? '').trim().replace(/\\/g, '/')
  if (!value) return ''
  const base = String(root ?? '').trim().replace(/\\/g, '/').replace(/\/+$/, '')
  const absolute = /^[A-Za-z]:\//.test(value) || value.startsWith('/')
  if (!absolute && base) value = `${base}/${value.replace(/^\.\//, '')}`
  const drive = /^[A-Za-z]:\//.exec(value)
  const prefix = drive ? value.slice(0, drive[0].length) : value.startsWith('/') ? '/' : ''
  const rest = value.slice(prefix.length)
  const out = []
  for (const part of rest.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') { if (out.length > 0) out.pop(); continue }
    out.push(part)
  }
  const normalized = `${prefix}${out.join('/')}`
  return drive ? normalized.toLowerCase() : normalized
}

/**
 * Model-visible text of a tool result, reconstructed only in memory to measure its UTF-8 size.
 * The text is never persisted: only the byte count is kept in metrics.
 */
export function resultTextOf(result) {
  if (typeof result === 'string') return result
  if (!result || typeof result !== 'object') return ''
  const blocks = Array.isArray(result.content) ? result.content : []
  const texts = blocks.filter((block) => block && block.type === 'text' && typeof block.text === 'string').map((block) => block.text)
  if (texts.length > 0) return texts.join('\n')
  if (typeof result.text === 'string') return result.text
  if (typeof result.value === 'string') return result.value
  if (result.value !== undefined && result.value !== null) {
    try { return JSON.stringify(result.value) } catch { return '' }
  }
  return ''
}

export function utf8Bytes(text) {
  return Buffer.byteLength(String(text ?? ''), 'utf8')
}

export function argumentFlag(args, name) {
  let value = args
  if (typeof value === 'string') {
    try { value = JSON.parse(value) } catch { return false }
  }
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && value[name] === true)
}

export function createMetricsStore(options = {}) {
  const filePath = typeof options.filePath === 'string' && options.filePath ? options.filePath : ''
  const maxSessions = Number.isInteger(options.maxSessions) && options.maxSessions > 0
    ? Math.min(1000, options.maxSessions)
    : MAX_METRICS_SESSIONS
  const now = typeof options.now === 'function' ? options.now : Date.now
  const version = cleanVersion(options.version)
  let enabled = options.enabled !== false
  let sessions = new Map()
  let audits = emptyAudits()
  let runtime = new WeakMap()
  let persistError = ''

  function load() {
    sessions = new Map()
    audits = emptyAudits()
    if (!filePath || !existsSync(filePath)) return
    try {
      const raw = JSON.parse(readFileSync(filePath, 'utf8'))
      if (!raw || typeof raw !== 'object' || raw.schema_version !== METRICS_SCHEMA_VERSION) return
      audits = sanitizeAudits(raw.audits)
      const list = Array.isArray(raw.sessions) ? raw.sessions : []
      const parsed = list.map((item) => sanitizeSession(item, now())).filter(Boolean)
      parsed.sort((a, b) => b.lastSeenAt - a.lastSeenAt)
      for (const session of parsed.slice(0, maxSessions)) sessions.set(session.session, session)
    } catch {
      sessions = new Map()
      audits = emptyAudits()
    }
  }

  function persistPayload() {
    return { schema_version: METRICS_SCHEMA_VERSION, audits: { ...audits }, sessions: [...sessions.values()] }
  }

  function save() {
    if (!enabled || !filePath) return
    try {
      mkdirSync(dirname(filePath), { recursive: true })
      const temp = `${filePath}.tmp-${process.pid}`
      writeFileSync(temp, `${JSON.stringify(persistPayload(), null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
      renameSync(temp, filePath)
      persistError = ''
    } catch (error) {
      persistError = error && error.message ? String(error.message) : String(error)
    }
  }

  load()

  function sessionKeyOf(agent, meta) {
    const raw = meta && meta.sessionId !== undefined
      ? meta.sessionId
      : agent && agent.session && agent.session.id !== undefined
        ? agent.session.id
        : agent && agent.id !== undefined ? agent.id : null
    if (raw === null || raw === undefined || raw === '') return ''
    return sessionMetricKey(raw)
  }

  function touchSession(agent, meta) {
    const key = sessionKeyOf(agent, meta)
    if (!key) return null
    const ts = now()
    let session = sessions.get(key)
    if (!session) {
      while (sessions.size >= maxSessions) {
        let oldestKey = null
        let oldestAt = Infinity
        for (const [candidateKey, candidate] of sessions) {
          if (candidate.lastSeenAt < oldestAt) { oldestAt = candidate.lastSeenAt; oldestKey = candidateKey }
        }
        if (oldestKey === null) break
        sessions.delete(oldestKey)
      }
      session = emptySession(key, ts)
      sessions.set(key, session)
    }
    session.lastSeenAt = ts
    if (meta && (meta.toolProfile === 'core' || meta.toolProfile === 'full')) session.toolProfile = meta.toolProfile
    if (meta && (meta.toolLoading === 'eager' || meta.toolLoading === 'on-demand')) session.toolLoading = meta.toolLoading
    if (version) {
      if (!session.firstVersion) session.firstVersion = version
      session.lastVersion = version
    }
    return session
  }

  function runtimeOf(agent) {
    let state = runtime.get(agent)
    if (!state) {
      state = { round: 0, group: null, pendingHints: [], pendingAdoption: [], pendingSummary: [], recentCalls: [] }
      runtime.set(agent, state)
    }
    return state
  }

  function advance(state, exec) {
    const group = exec.toolStep !== undefined && exec.toolStep !== null
      ? exec.toolStep
      : exec.rootCallId !== undefined && exec.rootCallId !== null
        ? exec.rootCallId
        : exec.callId !== undefined && exec.callId !== null ? exec.callId : null
    if (state.group === null && group !== null) {
      state.group = group
      state.round += 1
    } else if (group !== null && group !== state.group) {
      state.group = group
      state.round += 1
    } else if (group === null && state.group !== null) {
      state.group = null
      state.round += 1
    }
  }

  function prune(state) {
    state.pendingHints = state.pendingHints.filter((item) => item.expiresRound >= state.round)
    state.pendingAdoption = state.pendingAdoption.filter((item) => item.expiresRound >= state.round)
    state.pendingSummary = state.pendingSummary.filter((item) => item.expiresRound >= state.round)
  }

  function boundedPush(list, item) {
    if (list.length >= MAX_PENDING_PER_AGENT) list.shift()
    list.push(item)
  }

  function pushRecentCall(state, kind) {
    state.recentCalls.push(kind)
    while (state.recentCalls.length > ADOPTION_WINDOW) state.recentCalls.shift()
  }

  /** Register a session/mode as soon as an agent is created (metadata only, no tool call yet). */
  function beginSession(input = {}) {
    if (!enabled) return null
    const meta = {
      sessionId: input.sessionId,
      toolProfile: input.toolProfile,
      toolLoading: input.toolLoading,
    }
    const session = input.sessionId !== undefined && input.sessionId !== null && input.sessionId !== ''
      ? touchSession(null, meta)
      : null
    if (session) save()
    return session ? { ...session } : null
  }

  /**
   * Observe one completed root-level tool call. meta: { tracked:boolean, root?:string, sessionId?, toolProfile?, toolLoading? }.
   * Native grep/read counts are added only when `tracked` is true (the agent's workspace is a tracked Java target).
   */
  function observe(exec, result, meta = {}) {
    if (!enabled || !exec || !exec.agent || typeof exec.name !== 'string') return null
    const facade = normalizeFacadeName(exec.name)
    const jcodeName = normalizeJcodeCountName(exec.name)
    const nativeRead = jcodeName ? false : isNativeReadName(exec.name)
    const nativeGrep = jcodeName ? false : isNativeGrepName(exec.name)
    const nativeEdit = jcodeName ? false : isNativeEditName(exec.name)
    const nativeShell = jcodeName ? false : isNativeShellName(exec.name)
    if (!jcodeName && !nativeRead && !nativeGrep && !nativeEdit && !nativeShell) return null
    if ((nativeRead || nativeGrep || nativeEdit || nativeShell) && meta.tracked !== true) return null
    const session = touchSession(exec.agent, meta)
    if (!session) return null
    const state = runtimeOf(exec.agent)
    advance(state, exec)
    prune(state)

    if (jcodeName) {
      session.jcodeCalls = bump(session.jcodeCalls)
      session.jcodeTools[jcodeName] = bump(session.jcodeTools[jcodeName] || 0)
      const bytes = utf8Bytes(resultTextOf(result))
      session.jcodeBytes = add(session.jcodeBytes, bytes)
      session.jcodeBytesByTool[jcodeName] = add(session.jcodeBytesByTool[jcodeName] || 0, bytes)
      const summaryCall = argumentFlag(exec.arguments, 'summary_only')
      if (summaryCall) session.summaryOnlyCalls = bump(session.summaryOnlyCalls)
      pushRecentCall(state, 'jcode')
      if (!facade) {
        // Full-profile tool: counted as a jcode call, but it has no brief envelope/hints semantics.
        save()
        return { kind: 'jcode', tool: jcodeName }
      }
      session.facadeCalls = bump(session.facadeCalls)
      session.facadeCallsByFacade[facade] = bump(session.facadeCallsByFacade[facade] || 0)
      const errored = isErrorResult(result)
      if (errored) {
        session.facadeErrors = bump(session.facadeErrors)
        const errorKind = classifyFacadeError(result)
        if (errorKind === 'param') session.facadeParamErrors = bump(session.facadeParamErrors)
        else if (errorKind === 'server') session.facadeServerErrors = bump(session.facadeServerErrors)
        else if (errorKind === 'timeout') session.facadeTimeouts = bump(session.facadeTimeouts)
      }
      for (const pending of state.pendingHints) {
        if (!pending.converted && pending.facade === facade && state.round <= pending.expiresRound) {
          pending.converted = true
          session.hintsConverted = Math.min(session.hintsShown, bump(session.hintsConverted))
          const bucket = pending.typeKey ? session.hintsByType[pending.typeKey] : null
          if (bucket) bucket.converted = Math.min(bucket.shown, bump(bucket.converted))
        }
      }
      state.pendingHints = state.pendingHints.filter((pending) => !pending.converted && pending.expiresRound >= state.round)

      // A1：摘要之后对同一 facade 的非摘要成功调用，记一次下钻（不重复计算已被下钻过的摘要）。
      if (!errored && !summaryCall) {
        let drilledNow = false
        for (const pending of state.pendingSummary) {
          if (!pending.drilled && pending.facade === facade && state.round <= pending.expiresRound) {
            pending.drilled = true
            drilledNow = true
          }
        }
        if (drilledNow) session.summaryOnlyDrilldowns = Math.min(session.summaryOnlyFacadeCalls, bump(session.summaryOnlyDrilldowns))
        state.pendingSummary = state.pendingSummary.filter((pending) => !pending.drilled && pending.expiresRound >= state.round)
      }

      if (!errored) {
        const rawResult = result && typeof result === 'object' && 'value' in result ? result.value : result
        const files = extractEvidenceFiles(rawResult)
        if (files.length > 0) {
          const root = typeof meta.root === 'string' ? meta.root : agentRoot(exec.agent)
          const normalized = new Set(files.map((file) => comparableMetricPath(file, root)).filter(Boolean))
          if (normalized.size > 0) {
            const verify = extractVerifyCommands(rawResult)
            session.adoptionEligible = bump(session.adoptionEligible)
            boundedPush(state.pendingAdoption, {
              files: normalized,
              verify,
              expiresRound: state.round + ADOPTION_WINDOW,
              used: false,
              read: false,
              edit: false,
              verifyRun: false,
            })
          }
        } else if (summaryCall) {
          // A1：成功的 summary_only 调用不是「无证据」，而是刻意先要摘要；单独计数，再看后续是否下钻。
          session.summaryOnlyFacadeCalls = bump(session.summaryOnlyFacadeCalls)
          boundedPush(state.pendingSummary, { facade, expiresRound: state.round + SUMMARY_DRILLDOWN_WINDOW, drilled: false })
        } else if (FACADE_INFO_ONLY.has(facade)) {
          session.facadeInfoCalls = bump(session.facadeInfoCalls)
        } else {
          session.facadeNoEvidenceCalls = bump(session.facadeNoEvidenceCalls)
          session.facadeNoEvidenceByFacade[facade] = bump(session.facadeNoEvidenceByFacade[facade] || 0)
        }
      }
      save()
      return { kind: 'facade', facade }
    }

    if (!nativeRead && !nativeGrep) {
      // 原生 edit / shell 只是「证据被使用」的信号，不计入 native read/grep 调用数。
      if (!isErrorResult(result)) {
        const args = exec.arguments
        const root = typeof meta.root === 'string' ? meta.root : agentRoot(exec.agent)
        if (nativeEdit) {
          const paths = new Set(editedPathsOf(args).map((file) => comparableMetricPath(file, root)).filter(Boolean))
          if (paths.size > 0) markAdoption(state, session, paths, 'edit')
        } else if (nativeShell) {
          const command = shellCommandOf(args).replace(/\s+/g, ' ').trim()
          if (command) markAdoption(state, session, command, 'verify')
        }
      }
      save()
      return { kind: 'native', tool: nativeEdit ? 'edit' : 'shell' }
    }

    const nativeName = nativeRead ? 'read' : 'grep'
    session.native[nativeName] = bump(session.native[nativeName] || 0)
    if (state.recentCalls.includes('jcode')) session.nativeFollowup[nativeName] = bump(session.nativeFollowup[nativeName] || 0)
    pushRecentCall(state, 'native')
    if (nativeRead && !isErrorResult(result)) {
      const args = exec.arguments && typeof exec.arguments === 'object' ? exec.arguments : {}
      const rawPath = args.file_path ?? args.path ?? args.file
      const root = typeof meta.root === 'string' ? meta.root : agentRoot(exec.agent)
      const normalizedPath = comparableMetricPath(rawPath, root)
      if (normalizedPath) {
        markAdoption(state, session, normalizedPath, 'read')
      }
    }
    save()
    return { kind: 'native', tool: nativeName }
  }

  /**
   * Mark pending evidence as used by a signal:
   * - read:   a native read of one of the evidence files (old adoption gauge)
   * - edit:   a native edit/write/patch touching one of the evidence files
   * - verify: a native shell command containing one of the envelope's verify commands
   * Each signal counts at most once per pending evidence item within ADOPTION_WINDOW rounds.
   */
  function markAdoption(state, session, condition, signal) {
    for (const pending of state.pendingAdoption) {
      if (state.round > pending.expiresRound) continue
      let hit = false
      if (signal === 'verify') hit = Array.isArray(pending.verify) && pending.verify.some((cmd) => String(condition).includes(cmd))
      else if (signal === 'edit') hit = condition instanceof Set && [...condition].some((file) => pending.files.has(file))
      else hit = typeof condition === 'string' && pending.files.has(condition)
      if (!hit) continue
      if (!pending.used) {
        pending.used = true
        session.adoptionUsed = Math.min(session.adoptionEligible, bump(session.adoptionUsed))
      }
      if (signal === 'read' && !pending.read) {
        pending.read = true
        session.adoptionAdopted = Math.min(session.adoptionEligible, bump(session.adoptionAdopted))
      }
      if (signal === 'edit' && !pending.edit) {
        pending.edit = true
        session.adoptionEdited = Math.min(session.adoptionEligible, bump(session.adoptionEdited))
      }
      if (signal === 'verify' && !pending.verifyRun) {
        pending.verifyRun = true
        session.adoptionVerifyRun = Math.min(session.adoptionEligible, bump(session.adoptionVerifyRun))
      }
    }
  }

  function agentRoot(agent) {
    try {
      const root = agent && agent.session && agent.session.header ? agent.session.header.cwd : ''
      return typeof root === 'string' ? root : ''
    } catch {
      return ''
    }
  }

  /** Record that a hint for `facade` was actually delivered on this (already observed) native call. */
  function recordHintShown(exec, facade, meta = {}) {
    if (!enabled || !exec || !exec.agent || !FACADE_NAMES.has(facade)) return false
    const session = touchSession(exec.agent, meta)
    if (!session) return false
    const state = runtimeOf(exec.agent)
    advance(state, exec)
    prune(state)
    session.hintsShown = bump(session.hintsShown)
    const typeKey = hintTypeKey(facade, meta)
    if (validHintBucketKey(typeKey)) {
      const existing = session.hintsByType[typeKey]
      if (existing) existing.shown = bump(existing.shown)
      else if (Object.keys(session.hintsByType).length < MAX_HINT_BUCKETS) session.hintsByType[typeKey] = { shown: 1, converted: 0 }
    }
    boundedPush(state.pendingHints, { facade, typeKey, expiresRound: state.round + HINT_CONVERSION_WINDOW, converted: false })
    save()
    return true
  }

  function forget(agent) {
    runtime.delete(agent)
  }

  function recordAuditGenerated(reportCount = 0) {
    if (!enabled) return
    audits.auditsCompleted = bump(audits.auditsCompleted)
    audits.reportsGenerated = add(audits.reportsGenerated, reportCount)
    save()
  }

  function recordAuditFailed() {
    if (!enabled) return
    audits.auditsFailed = bump(audits.auditsFailed)
    save()
  }

  function recordReportOpened() {
    if (!enabled) return
    audits.reportsOpened = bump(audits.reportsOpened)
    save()
  }

  function setEnabled(value) {
    enabled = value !== false
  }

  function clear() {
    sessions = new Map()
    audits = emptyAudits()
    runtime = new WeakMap()
    persistError = ''
    if (filePath) {
      try { rmSync(filePath, { force: true }) } catch { /* ignore */ }
    }
  }

  function totals() {
    const jcodeByTool = {}
    const jcodeBytesByTool = {}
    const native = { grep: 0, read: 0 }
    const nativeFollowup = { grep: 0, read: 0 }
    let jcodeCalls = 0
    let jcodeBytes = 0
    let summaryOnlyCalls = 0
    let hintsShown = 0
    let hintsConverted = 0
    let adoptionEligible = 0
    let adoptionAdopted = 0
    let facadeCalls = 0
    let facadeErrors = 0
    let facadeParamErrors = 0
    let facadeServerErrors = 0
    let facadeTimeouts = 0
    let facadeNoEvidenceCalls = 0
    let facadeInfoCalls = 0
    let summaryOnlyFacadeCalls = 0
    let summaryOnlyDrilldowns = 0
    let adoptionEdited = 0
    let adoptionVerifyRun = 0
    let adoptionUsed = 0
    let firstSeenAt = null
    let lastSeenAt = null
    const byMode = { eager: { sessions: 0, jcodeCalls: 0 }, 'on-demand': { sessions: 0, jcodeCalls: 0 } }
    const hintsByType = {}
    const byFacade = {}
    const byTrigger = {}
    const byReason = {}
    const facadeCallsByFacade = {}
    const facadeNoEvidenceByFacade = {}
    const versionCounts = {}
    const addBucket = (target, name, bucket) => {
      if (!target[name]) target[name] = { shown: 0, converted: 0 }
      target[name].shown = add(target[name].shown, bucket.shown)
      target[name].converted = Math.min(target[name].shown, add(target[name].converted, bucket.converted))
    }
    for (const session of sessions.values()) {
      if (Number.isFinite(session.firstSeenAt) && (firstSeenAt == null || session.firstSeenAt < firstSeenAt)) firstSeenAt = session.firstSeenAt
      if (Number.isFinite(session.lastSeenAt) && (lastSeenAt == null || session.lastSeenAt > lastSeenAt)) lastSeenAt = session.lastSeenAt
      jcodeCalls = add(jcodeCalls, session.jcodeCalls)
      jcodeBytes = add(jcodeBytes, session.jcodeBytes)
      summaryOnlyCalls = add(summaryOnlyCalls, session.summaryOnlyCalls)
      hintsShown = add(hintsShown, session.hintsShown)
      hintsConverted = add(hintsConverted, session.hintsConverted)
      adoptionEligible = add(adoptionEligible, session.adoptionEligible)
      adoptionAdopted = add(adoptionAdopted, session.adoptionAdopted)
      adoptionEdited = add(adoptionEdited, session.adoptionEdited)
      adoptionVerifyRun = add(adoptionVerifyRun, session.adoptionVerifyRun)
      adoptionUsed = add(adoptionUsed, session.adoptionUsed)
      facadeCalls = add(facadeCalls, session.facadeCalls)
      facadeInfoCalls = add(facadeInfoCalls, session.facadeInfoCalls)
      summaryOnlyFacadeCalls = add(summaryOnlyFacadeCalls, session.summaryOnlyFacadeCalls)
      summaryOnlyDrilldowns = add(summaryOnlyDrilldowns, session.summaryOnlyDrilldowns)
      facadeErrors = add(facadeErrors, session.facadeErrors)
      facadeParamErrors = add(facadeParamErrors, session.facadeParamErrors)
      facadeServerErrors = add(facadeServerErrors, session.facadeServerErrors)
      facadeTimeouts = add(facadeTimeouts, session.facadeTimeouts)
      facadeNoEvidenceCalls = add(facadeNoEvidenceCalls, session.facadeNoEvidenceCalls)
      for (const name of Object.keys(session.facadeCallsByFacade || {})) facadeCallsByFacade[name] = add(facadeCallsByFacade[name] || 0, session.facadeCallsByFacade[name])
      for (const name of Object.keys(session.facadeNoEvidenceByFacade || {})) facadeNoEvidenceByFacade[name] = add(facadeNoEvidenceByFacade[name] || 0, session.facadeNoEvidenceByFacade[name])
      const observedVersion = cleanVersion(session.lastVersion) || cleanVersion(session.firstVersion) || 'unknown'
      versionCounts[observedVersion] = add(versionCounts[observedVersion] || 0, 1)
      native.grep = add(native.grep, session.native.grep)
      native.read = add(native.read, session.native.read)
      nativeFollowup.grep = add(nativeFollowup.grep, session.nativeFollowup.grep)
      nativeFollowup.read = add(nativeFollowup.read, session.nativeFollowup.read)
      for (const name of Object.keys(session.jcodeTools)) jcodeByTool[name] = add(jcodeByTool[name] || 0, session.jcodeTools[name])
      for (const name of Object.keys(session.jcodeBytesByTool)) jcodeBytesByTool[name] = add(jcodeBytesByTool[name] || 0, session.jcodeBytesByTool[name])
      const mode = session.toolLoading === 'on-demand' ? 'on-demand' : 'eager'
      byMode[mode].sessions += 1
      byMode[mode].jcodeCalls = add(byMode[mode].jcodeCalls, session.jcodeCalls)
      for (const [key, bucket] of Object.entries(session.hintsByType || {})) {
        if (!validHintBucketKey(key) || !bucket) continue
        if (!hintsByType[key]) hintsByType[key] = { shown: 0, converted: 0 }
        hintsByType[key].shown = add(hintsByType[key].shown, bucket.shown)
        hintsByType[key].converted = Math.min(hintsByType[key].shown, add(hintsByType[key].converted, bucket.converted))
        const [trigger, facade, reason] = key.split(':')
        addBucket(byTrigger, trigger, bucket)
        addBucket(byFacade, facade, bucket)
        addBucket(byReason, reason, bucket)
      }
    }
    // —— 采用率派生视图（只由上面的计数器推导，不新增采集面、不存储代码内容） ——
    const nativeTotal = add(native.grep, native.read)
    const nativeFollowupTotal = add(nativeFollowup.grep, nativeFollowup.read)
    const observedToolCalls = add(jcodeCalls, nativeTotal)
    const toolUsage = Object.keys(jcodeByTool)
      .filter((name) => jcodeByTool[name] > 0)
      .map((name) => {
        const calls = jcodeByTool[name]
        const bytes = jcodeBytesByTool[name] || 0
        return {
          name,
          calls,
          bytes,
          callShare: jcodeCalls > 0 ? calls / jcodeCalls : null,
          bytesPerCall: calls > 0 ? bytes / calls : null,
          byteShare: jcodeBytes > 0 ? bytes / jcodeBytes : null,
        }
      })
      .sort((a, b) => b.calls - a.calls || b.bytes - a.bytes || a.name.localeCompare(b.name))
    return {
      sessions: sessions.size,
      jcodeCalls,
      jcodeByTool,
      jcodeBytes,
      jcodeBytesByTool,
      jcodeBytesPerCall: jcodeCalls > 0 ? jcodeBytes / jcodeCalls : null,
      summaryOnlyCalls,
      native,
      nativeFollowup,
      hintsShown,
      hintsConverted,
      hintsUnconverted: Math.max(0, hintsShown - hintsConverted),
      hintsByType,
      byFacade,
      byTrigger,
      byReason,
      facadeCalls,
      facadeErrors,
      facadeParamErrors,
      facadeServerErrors,
      facadeTimeouts,
      facadeNoEvidenceCalls,
      facadeInfoCalls,
      facadeCallsByFacade,
      facadeNoEvidenceByFacade,
      adoptionEligible,
      adoptionAdopted,
      adoptionEdited,
      adoptionVerifyRun,
      adoptionUsed,
      /** Wilson 95% 区间 [lower, upper]；样本少时区间宽，别把 1/1 当结论。分母为 0 时为 null。 */
      adoptionIntervals: {
        read: wilsonInterval(adoptionAdopted, adoptionEligible),
        edited: wilsonInterval(adoptionEdited, adoptionEligible),
        verifyRun: wilsonInterval(adoptionVerifyRun, adoptionEligible),
        used: wilsonInterval(adoptionUsed, adoptionEligible),
      },
      hintsConversionInterval: wilsonInterval(hintsConverted, hintsShown),
      summaryOnlyFacadeCalls,
      summaryOnlyDrilldowns,
      summaryDrilldownRate: summaryOnlyFacadeCalls > 0 ? summaryOnlyDrilldowns / summaryOnlyFacadeCalls : null,
      facadeErrorRate: facadeCalls > 0 ? facadeErrors / facadeCalls : null,
      versions: Object.keys(versionCounts).map((version) => ({ version, sessions: versionCounts[version] })).sort((a, b) => b.sessions - a.sessions || a.version.localeCompare(b.version)),
      hintConversionRate: hintsShown > 0 ? hintsConverted / hintsShown : null,
      adoptionRate: adoptionEligible > 0 ? adoptionAdopted / adoptionEligible : null,
      byMode,
      firstSeenAt,
      lastSeenAt,
      avgCallsPerSession: sessions.size > 0 ? jcodeCalls / sessions.size : null,
      nativeTotal,
      nativeFollowupTotal,
      observedToolCalls,
      // 索引工具占「已观测工具调用」的份额：分母 = JCodeIndex 调用 + 被追踪工作区的原生 grep/read。
      jcodeShare: observedToolCalls > 0 ? jcodeCalls / observedToolCalls : null,
      summaryOnlyRate: jcodeCalls > 0 ? summaryOnlyCalls / jcodeCalls : null,
      // 每次 JCodeIndex 调用后窗口内跟随的原生 grep/read 次数；偏高提示可能需要二次确认，不等于失败。
      nativeFollowupRate: jcodeCalls > 0 ? nativeFollowupTotal / jcodeCalls : null,
      toolUsage,
    }
  }

  function snapshot() {
    const list = [...sessions.values()]
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
      .map((session) => ({
        session: session.session,
        firstSeenAt: session.firstSeenAt,
        lastSeenAt: session.lastSeenAt,
        toolProfile: session.toolProfile,
        toolLoading: session.toolLoading,
        jcodeCalls: session.jcodeCalls,
        jcodeTools: { ...session.jcodeTools },
        jcodeBytes: session.jcodeBytes,
        jcodeBytesByTool: { ...session.jcodeBytesByTool },
        summaryOnlyCalls: session.summaryOnlyCalls,
        native: { ...session.native },
        nativeFollowup: { ...session.nativeFollowup },
        hintsShown: session.hintsShown,
        hintsConverted: session.hintsConverted,
        hintsByType: copyHintBuckets(session.hintsByType),
        firstVersion: session.firstVersion,
        lastVersion: session.lastVersion,
        facadeCalls: session.facadeCalls,
        facadeCallsByFacade: { ...session.facadeCallsByFacade },
        facadeErrors: session.facadeErrors,
        facadeParamErrors: session.facadeParamErrors,
        facadeServerErrors: session.facadeServerErrors,
        facadeTimeouts: session.facadeTimeouts,
        facadeNoEvidenceCalls: session.facadeNoEvidenceCalls,
        facadeNoEvidenceByFacade: { ...session.facadeNoEvidenceByFacade },
        facadeInfoCalls: session.facadeInfoCalls,
        summaryOnlyFacadeCalls: session.summaryOnlyFacadeCalls,
        summaryOnlyDrilldowns: session.summaryOnlyDrilldowns,
        adoptionEligible: session.adoptionEligible,
        adoptionAdopted: session.adoptionAdopted,
        adoptionEdited: session.adoptionEdited,
        adoptionVerifyRun: session.adoptionVerifyRun,
        adoptionUsed: session.adoptionUsed,
      }))
    return {
      schema_version: METRICS_SCHEMA_VERSION,
      enabled,
      generated_at: new Date(now()).toISOString(),
      retention: {
        max_sessions: maxSessions,
        max_pending_per_agent: MAX_PENDING_PER_AGENT,
        window_turns: ADOPTION_WINDOW,
        summary_drilldown_window: SUMMARY_DRILLDOWN_WINDOW,
      },
      totals: totals(),
      sessions: list,
      audits: { ...audits },
    }
  }

  return {
    get enabled() { return enabled },
    get persistError() { return persistError },
    beginSession, observe, recordHintShown, forget, recordAuditGenerated, recordAuditFailed, recordReportOpened,
    setEnabled, clear, snapshot, filePath,
  }
}
