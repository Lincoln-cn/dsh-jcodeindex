import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  METRICS_SCHEMA_VERSION,
  MAX_METRICS_SESSIONS,
  classifyFacadeError,
  comparableMetricPath,
  createMetricsStore,
  extractEvidenceFiles,
  sessionMetricKey,
} from '../lib/metrics.js'

const ROOT = 'D:/work/secret-project'
const FACADE = (name) => `mcp__jcodeindex__${name}`
let seq = 0

function freshDir() {
  return mkdtempSync(join(tmpdir(), 'dsh-jci-metrics-'))
}

function makeAgent(sessionId, root = ROOT) {
  return { id: `agent-${sessionId}`, session: { id: sessionId, header: { cwd: root } } }
}

function step(agent, name, args = {}, roundGroup = {}) {
  seq += 1
  return { callId: `call-${seq}`, rootCallId: `call-${seq}`, name, arguments: args, agent, toolStep: roundGroup }
}

test('metrics：按 session 统计各 jcode 工具调用、模式与原生 grep/read 对比；无代码/路径/原始会话泄露', () => {
  const dir = freshDir()
  const file = join(dir, 'metrics.json')
  try {
    let now = 1_700_000_000_000
    const store = createMetricsStore({ filePath: file, now: () => now })
    const a = makeAgent('secret-session-alpha', ROOT)
    const b = makeAgent('secret-session-beta', ROOT)
    store.beginSession({ sessionId: a.session.id, toolProfile: 'core', toolLoading: 'eager' })
    store.beginSession({ sessionId: b.session.id, toolProfile: 'full', toolLoading: 'on-demand' })

    const secretLine = 'String password = "TOP-SECRET-VALUE";'
    assert.equal(store.observe(step(a, FACADE('jcode_impact'), { name: 'password' }), { value: { answer: 'x', evidence: [{ file: 'src/Foo.java', line: secretLine, symbol: 'password' }] } }, { tracked: true, root: ROOT, toolProfile: 'core', toolLoading: 'eager' }).facade, 'jcode_impact')
    store.observe(step(a, FACADE('jcode_impact')), { value: { evidence: [] } }, { tracked: true, root: ROOT })
    store.observe(step(a, FACADE('jcode_routes')), { value: { answer: 'none' } }, { tracked: true, root: ROOT })
    // 错误结果也计调用，但不产生采纳机会。
    store.observe(step(a, FACADE('jcode_beans')), { isError: true, value: { error: secretLine } }, { tracked: true, root: ROOT })
    // 原生工具：仅被跟踪工作区的根调用计入（这里 store 不判断 parent，由插件钩子负责过滤嵌套）；非 jcode 工具忽略。
    store.observe(step(a, 'grep', { pattern: 'password' }), { value: { matches: [{ path: 'src/Foo.java', lineNumber: 1, line: secretLine }] } }, { tracked: true, root: ROOT })
    store.observe(step(a, 'read', { file_path: join(ROOT, 'README.md') }), { value: { lines: [{ number: 1, text: secretLine }] } }, { tracked: true, root: ROOT })
    assert.equal(store.observe(step(a, 'grep'), { value: {} }, { tracked: false }), null)
    // 3.9 起 write 是「证据被使用」的信号工具：返回 native/edit，但不计入 native grep/read 调用数，也不产生采纳机会。
    assert.deepEqual(store.observe(step(a, 'write'), { value: {} }, { tracked: true, root: ROOT }), { kind: 'native', tool: 'edit' })
    // full 会话的 MCP 工具也计入 jcode 调用（只计调用，不参与 facade 提示转化/证据采纳），与另一个 session 分开计数。
    store.observe(step(b, 'search_code'), { value: {} }, { tracked: true, root: ROOT, toolProfile: 'full', toolLoading: 'on-demand' })
    store.observe(step(b, 'mcp__jcodeindex__find_symbol', { name: 'pay' }), { value: {} }, { tracked: true, root: ROOT, toolProfile: 'full', toolLoading: 'on-demand' })
    assert.equal(store.observe(step(b, 'mcp__other__search_code'), { value: {} }, { tracked: true, root: ROOT }), null)
    assert.equal(store.observe(step(b, 'mcp__other__health'), { value: {} }, { tracked: true, root: ROOT }), null)
    store.observe(step(b, FACADE('jcode_audit')), { value: { report: { summary: { total_candidates: 1 } }, evidence: [] } }, { tracked: true, root: ROOT })

    now += 5000
    store.recordHintShown(step(a, 'grep'), 'jcode_impact', { root: ROOT })
    store.recordHintShown(step(a, 'read'), 'jcode_routes', { root: ROOT })
    store.observe(step(a, FACADE('jcode_impact')), { value: { evidence: [] } }, { tracked: true, root: ROOT })
    store.recordAuditGenerated(2)
    store.recordReportOpened()
    store.recordAuditFailed()

    const snap = store.snapshot()
    assert.equal(snap.schema_version, METRICS_SCHEMA_VERSION)
    assert.equal(snap.enabled, true)
    assert.equal(snap.totals.sessions, 2)
    assert.equal(snap.totals.jcodeCalls, 8)
    assert.deepEqual(snap.totals.jcodeByTool, { jcode_impact: 3, jcode_routes: 1, jcode_beans: 1, jcode_audit: 1, search_code: 1, find_symbol: 1 })
    assert.deepEqual(snap.totals.native, { grep: 1, read: 1 })
    assert.equal(snap.totals.hintsShown, 2)
    assert.equal(snap.totals.hintsConverted, 1)
    assert.equal(snap.totals.hintConversionRate, 0.5)
    // 只有带 evidence 的成功 facade 结果产生采纳机会：impact#1→Foo.java(round1)；impact#3 无证据不计；audit 仅 report 不计。
    assert.equal(snap.totals.adoptionEligible, 1)
    assert.equal(snap.totals.adoptionAdopted, 0)
    assert.equal(snap.totals.adoptionRate, 0)
    assert.deepEqual(snap.totals.byMode, { eager: { sessions: 1, jcodeCalls: 5 }, 'on-demand': { sessions: 1, jcodeCalls: 3 } })
    // —— 采用度派生视图：只由已有计数器推导 ——
    assert.equal(snap.totals.nativeTotal, 2)
    assert.equal(snap.totals.observedToolCalls, 10)
    assert.equal(snap.totals.jcodeShare, 0.8)
    assert.equal(snap.totals.avgCallsPerSession, 4)
    assert.equal(snap.totals.summaryOnlyRate, 0)
    assert.equal(snap.totals.nativeFollowupTotal, 2)
    assert.equal(snap.totals.nativeFollowupRate, 2 / 8)
    assert.equal(snap.totals.toolUsage[0].name, 'jcode_impact')
    assert.equal(snap.totals.toolUsage[0].calls, 3)
    assert.equal(snap.totals.toolUsage[0].callShare, 3 / 8)
    assert.equal(snap.totals.toolUsage[0].bytesPerCall, snap.totals.jcodeBytesByTool.jcode_impact / 3)
    assert.equal(typeof snap.totals.firstSeenAt, 'number')
    assert.equal(typeof snap.totals.lastSeenAt, 'number')
    assert.deepEqual(snap.audits, { reportsGenerated: 2, reportsOpened: 1, auditsCompleted: 1, auditsFailed: 1 })

    // 会话以哈希键出现，原始 session id、仓库根路径、代码内容均不出现在导出与磁盘文件中。
    const exported = JSON.stringify(snap)
    const persisted = readFileSync(file, 'utf8')
    for (const text of [exported, persisted]) {
      assert.equal(text.includes('secret-session-alpha'), false)
      assert.equal(text.includes('TOP-SECRET-VALUE'), false)
      assert.equal(text.includes('secret-project'), false)
      assert.equal(text.includes('src/Foo.java'), false)
      assert.equal(text.includes('src\\Foo.java'), false)
    }
    const alpha = snap.sessions.find((s) => s.session === sessionMetricKey('secret-session-alpha'))
    assert.equal(alpha.toolProfile, 'core')
    assert.equal(alpha.toolLoading, 'eager')
    assert.deepEqual(alpha.jcodeTools, { jcode_impact: 3, jcode_routes: 1, jcode_beans: 1 })
    assert.deepEqual(alpha.native, { grep: 1, read: 1 })
    assert.equal(alpha.hintsShown, 2)
    assert.equal(alpha.hintsConverted, 1)
    assert.equal(alpha.facadeCalls, 5)
    assert.equal(alpha.facadeErrors, 1)
    assert.equal(alpha.facadeParamErrors, 0)
    assert.equal(alpha.facadeServerErrors, 0)
    assert.equal(alpha.facadeTimeouts, 0)
    assert.equal(alpha.facadeNoEvidenceCalls, 3)
    assert.deepEqual(alpha.hintsByType, {
      'unknown:jcode_impact:unknown': { shown: 1, converted: 1 },
      'unknown:jcode_routes:unknown': { shown: 1, converted: 0 },
    })
    assert.equal(snap.totals.hintsUnconverted, 1)
    assert.equal(snap.totals.facadeCalls, 6)
    assert.equal(snap.totals.facadeErrors, 1)
    assert.equal(snap.totals.facadeParamErrors, 0)
    assert.equal(snap.totals.facadeServerErrors, 0)
    assert.equal(snap.totals.facadeTimeouts, 0)
    assert.equal(snap.totals.facadeNoEvidenceCalls, 4)
    assert.deepEqual(snap.totals.byTrigger, { unknown: { shown: 2, converted: 1 } })
    assert.deepEqual(snap.totals.byReason, { unknown: { shown: 2, converted: 1 } })
    assert.deepEqual(snap.totals.byFacade, {
      jcode_impact: { shown: 1, converted: 1 },
      jcode_routes: { shown: 1, converted: 0 },
    })
    assert.equal(snap.sessions[0].session, sessionMetricKey('secret-session-alpha')) // 最近一次提示后 alpha 的 lastSeenAt 最新
    assert.deepEqual(Object.keys(snap.sessions[0]).sort(), [
      'adoptionAdopted', 'adoptionEdited', 'adoptionEligible', 'adoptionUsed', 'adoptionVerifyRun',
      'facadeCalls', 'facadeCallsByFacade', 'facadeErrors', 'facadeInfoCalls', 'facadeNoEvidenceByFacade',
      'facadeNoEvidenceCalls', 'facadeParamErrors', 'facadeServerErrors', 'facadeTimeouts',
      'firstSeenAt', 'firstVersion', 'hintsByType', 'hintsConverted', 'hintsShown', 'jcodeBytes',
      'jcodeBytesByTool', 'jcodeCalls', 'jcodeTools', 'lastSeenAt', 'lastVersion', 'native', 'nativeFollowup',
      'session', 'summaryOnlyCalls', 'summaryOnlyDrilldowns', 'summaryOnlyFacadeCalls', 'toolLoading', 'toolProfile',
    ])

    // 新实例从磁盘恢复同样的聚合。
    const reloaded = createMetricsStore({ filePath: file, now: () => now }).snapshot()
    assert.deepEqual(reloaded.totals, snap.totals)
    assert.deepEqual(reloaded.audits, snap.audits)
    assert.equal(reloaded.sessions.length, 2)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('metrics：结果体积按 UTF-8 字节计数、summary_only 与最近 3 次调用内的原生跟进；只落盘计数不含正文', () => {
  const dir = freshDir()
  const file = join(dir, 'metrics.json')
  try {
    let now = 1_760_000_000_000
    const store = createMetricsStore({ filePath: file, now: () => now })
    const a = makeAgent('bytes-followup-session')
    const text = '结果：引用 3 条\nsecret-token-绝不可落盘'
    const bytes = Buffer.byteLength(text, 'utf8')
    const g1 = {}
    store.observe(step(a, FACADE('jcode_impact'), { name: 'secret-symbol' }, g1), { content: [{ type: 'text', text }] }, { tracked: true, root: ROOT, toolProfile: 'core', toolLoading: 'eager' })
    store.observe(step(a, FACADE('jcode_impact'), { name: 'x' }, g1), { content: [{ type: 'text', text: 'ab' }, { type: 'text', text: '中文' }] }, { tracked: true, root: ROOT, toolProfile: 'core', toolLoading: 'eager' })
    const r = (n, extra = {}) => ({ callId: `c-${n}`, rootCallId: `c-${n}`, name: 'read', arguments: { file_path: 'src/Foo.java' }, agent: a, toolStep: {}, ...extra })
    // 原生 read 紧跟 2 次 jcode 调用（窗口内）：计 1 次跟进。
    store.observe(r(1), { value: { lines: [] } }, { tracked: true, root: ROOT })
    // 紧接着的 read：最近 3 次（含两条 jcode）仍有 jcode：再计 1。
    store.observe(r(2), { value: { lines: [] } }, { tracked: true, root: ROOT })
    // 再一条 grep：窗口仍含 jcode（jcode, read, read）：计 grep 跟进 1。
    store.observe({ ...r(3), name: 'grep', arguments: { pattern: 'x' } }, { value: { matches: [] } }, { tracked: true, root: ROOT })
    // 再过 3 次 native 后 jcode 已滑出窗口：不跟进。
    store.observe(r(4), { value: {} }, { tracked: true, root: ROOT })
    store.observe(r(5), { value: {} }, { tracked: true, root: ROOT })
    store.observe(r(6), { value: {} }, { tracked: true, root: ROOT })
    store.observe(r(7), { value: {} }, { tracked: true, root: ROOT })
    assert.equal(store.observe(r(8), { value: {} }, { tracked: false, root: ROOT }), null) // 非目标仓不计
    // summary_only:true（对象/JSON 字符串两种入参）计入 summaryOnlyCalls；full 底层工具也计体积。
    store.observe(step(a, FACADE('jcode_audit'), { mode: 'all', summary_only: true }), { content: [{ type: 'text', text: 'x' }] }, { tracked: true, root: ROOT, toolProfile: 'core', toolLoading: 'eager' })
    store.observe(step(a, FACADE('jcode_routes'), { summary_only: true }), { content: [{ type: 'text', text: 'y' }] }, { tracked: true, root: ROOT, toolProfile: 'core', toolLoading: 'eager' })
    store.observe(step(a, 'mcp__jcodeindex__find_symbol', '{"name":"z","summary_only":true}'), { content: [{ type: 'text', text: 'z' }] }, { tracked: true, root: ROOT, toolProfile: 'full', toolLoading: 'full' })
    store.observe(step(a, FACADE('jcode_impact'), { summary_only: false }), { content: [{ type: 'text', text: 'zz' }] }, { tracked: true, root: ROOT, toolProfile: 'core', toolLoading: 'eager' })
    const snap = store.snapshot()
    const s = snap.sessions.find((row) => row.session === sessionMetricKey('bytes-followup-session'))
    assert.equal(s.jcodeBytes, bytes + Buffer.byteLength('ab\n中文') + 1 + 1 + 1 + 2)
    assert.deepEqual(s.jcodeBytesByTool, {
      jcode_impact: bytes + Buffer.byteLength('ab\n中文') + 2,
      jcode_audit: 1,
      jcode_routes: 1,
      find_symbol: 1,
    })
    assert.equal(s.summaryOnlyCalls, 3)
    assert.equal(s.jcodeCalls, 6)
    assert.deepEqual(s.native, { grep: 1, read: 6 })
    assert.deepEqual(s.nativeFollowup, { grep: 1, read: 2 })
    assert.deepEqual(snap.totals.nativeFollowup, { grep: 1, read: 2 })
    assert.equal(snap.totals.jcodeBytes, s.jcodeBytes)
    assert.equal(snap.totals.jcodeBytesPerCall, s.jcodeBytes / 6)
    assert.deepEqual(snap.totals.jcodeBytesByTool, s.jcodeBytesByTool)
    assert.equal(snap.totals.summaryOnlyCalls, 3)
    const persisted = readFileSync(file, 'utf8')
    for (const leaked of ['secret-token-绝不可落盘', 'secret-symbol', 'bytes-followup-session', 'src/Foo.java']) {
      assert.equal(persisted.includes(leaked), false)
      assert.equal(JSON.stringify(snap).includes(leaked), false)
    }
    // 重新加载后一致。
    assert.deepEqual(createMetricsStore({ filePath: file, now: () => now }).snapshot().totals, snap.totals)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('metrics：hint 仅在展示后 3 轮内调用同名 facade 计转化；其他 facade/超窗不计', () => {
  const dir = freshDir()
  try {
    let now = 1_750_000_000_000
    const store = createMetricsStore({ filePath: join(dir, 'm.json'), now: () => now })
    const a = makeAgent('hint-session')
    const g1 = {}
    store.observe(step(a, 'grep', {}, g1), { value: {} }, { tracked: true, root: ROOT })
    assert.equal(store.recordHintShown(step(a, 'grep', {}, g1), 'jcode_impact'), true)
    assert.equal(store.recordHintShown(step(a, 'grep', {}, g1), 'not_a_facade'), false)
    // 同轮内调用其他 facade 不算转化。
    store.observe(step(a, FACADE('jcode_routes')), { value: {} }, { tracked: true, root: ROOT })
    // 第 4 轮（r+3）调用目标 facade：转化。
    store.observe(step(a, FACADE('jcode_impact')), { value: {} }, { tracked: true, root: ROOT })
    store.observe(step(a, FACADE('jcode_impact')), { value: {} }, { tracked: true, root: ROOT })
    // 第二次提示后隔 4 轮（r+4）才调用：不算转化，也不能重复转化旧提示。
    store.recordHintShown(step(a, 'read'), 'jcode_audit') // 此时进入新的一轮（r）
    store.observe(step(a, FACADE('jcode_beans')), { value: {} }, { tracked: true, root: ROOT }) // r+1
    store.observe(step(a, FACADE('jcode_beans')), { value: {} }, { tracked: true, root: ROOT }) // r+2
    store.observe(step(a, FACADE('jcode_beans')), { value: {} }, { tracked: true, root: ROOT }) // r+3
    store.observe(step(a, FACADE('jcode_audit')), { value: {} }, { tracked: true, root: ROOT }) // r+4：已超窗，不计
    store.observe(step(a, FACADE('jcode_audit')), { value: {} }, { tracked: true, root: ROOT })
    const t = store.snapshot().totals
    assert.equal(t.hintsShown, 2)
    assert.equal(t.hintsConverted, 1)
    assert.deepEqual(t.jcodeByTool, { jcode_impact: 2, jcode_routes: 1, jcode_audit: 2, jcode_beans: 3 })
    assert.equal(t.hintConversionRate, 0.5)

    // 边界：提示当轮（r+3）内转化；恰好 r+3 计，r+4 不计（上面已覆盖第 2 条提示为第 5 轮 → 不计）。
    const b = makeAgent('hint-boundary')
    store.observe(step(b, 'grep'), { value: {} }, { tracked: true, root: ROOT })
    store.recordHintShown(step(b, 'grep'), 'jcode_config')
    store.observe(step(b, FACADE('jcode_config')), { value: {} }, { tracked: true, root: ROOT })
    const t2 = store.snapshot().totals
    assert.equal(t2.hintsShown, 3)
    assert.equal(t2.hintsConverted, 2)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('metrics：jcode 结果 evidence 文件在 3 轮内被原生 read 采纳才计采纳；不同路径/超窗/错误不计', () => {
  const dir = freshDir()
  try {
    let now = 1_760_000_000_000
    const store = createMetricsStore({ filePath: join(dir, 'm.json'), now: () => now })
    const a = makeAgent('adopt-session')
    const meta = { tracked: true, root: ROOT, toolProfile: 'core', toolLoading: 'eager' }
    // round1: facade 证据含相对路径 src/Foo.java 与绝对路径（反斜杠、不同大小写盘符）。
    store.observe(step(a, FACADE('jcode_impact')), { value: { evidence: [
      { file: 'src\\Foo.java', line: 10, symbol: 'foo', note: 'secret-note' },
      { file: 'src/Foo.java', line: 11, symbol: 'foo' },
      { file: 'D:\\Work\\Secret-Project\\src\\Bar.java', line: 1 },
    ] } }, meta)
    // 其他文件 read → 不计采纳，但计原生 read。
    store.observe(step(a, 'read', { file_path: join(ROOT, 'README.md') }), { value: {} }, meta)
    // round3: 大小写/分隔符不同但同一文件 → 采纳一次。
    store.observe(step(a, 'read', { file_path: 'd:\\work\\secret-project\\SRC\\foo.java' }), { value: {} }, meta)
    // 同一个 facade 结果的其他 evidence 也能各自采纳。
    store.observe(step(a, 'read', { file_path: 'd:/work/secret-project/src/bar.java' }), { value: {} }, meta)
    store.observe(step(a, 'read', { file_path: 'd:/work/secret-project/src/bar.java' }), { value: {} }, meta)
    let t = store.snapshot().totals
    assert.equal(t.adoptionEligible, 1)
    assert.equal(t.adoptionAdopted, 1)
    assert.equal(t.adoptionRate, 1)
    assert.deepEqual(t.native, { grep: 0, read: 4 })

    // 超窗：facade round1 → read 在 round5（r+4）不计。
    const b = makeAgent('adopt-expired')
    store.observe(step(b, FACADE('jcode_audit')), { value: { evidence: [{ file: 'src/Late.java' }] } }, meta)
    store.observe(step(b, 'read', { file_path: join(ROOT, 'pom.xml') }), { value: {} }, meta)
    store.observe(step(b, 'read', { file_path: join(ROOT, 'pom.xml') }), { value: {} }, meta)
    store.observe(step(b, 'read', { file_path: join(ROOT, 'pom.xml') }), { value: {} }, meta)
    store.observe(step(b, 'read', { file_path: 'src/Late.java' }), { value: {} }, meta)
    let snap = store.snapshot()
    assert.equal(snap.totals.adoptionEligible, 2)
    assert.equal(snap.totals.adoptionAdopted, 1)
    assert.equal(snap.totals.adoptionRate, 0.5)

    // 错误结果不产生资格；grep 结果本身不算采纳（只有原生 read 才计入 adopted）。
    const c = makeAgent('adopt-error')
    store.observe(step(c, FACADE('jcode_impact')), { isError: true, value: { evidence: [{ file: 'src/Err.java' }] } }, meta)
    store.observe(step(c, 'read', { file_path: join(ROOT, 'src/Err.java') }), { value: {} }, meta)
    store.observe(step(c, FACADE('jcode_impact')), { value: { evidence: [{ file: 'src/GrepOnly.java' }] } }, meta)
    store.observe(step(c, 'grep', { path: 'src/GrepOnly.java' }), { value: { matches: [{ path: 'src/GrepOnly.java' }] } }, meta)
    snap = store.snapshot()
    assert.equal(snap.totals.adoptionEligible, 3)
    assert.equal(snap.totals.adoptionAdopted, 1)
    assert.equal(snap.totals.native.read, 9)
    assert.equal(snap.totals.native.grep, 1)

    // 路径规范化仅用于运行时匹配：不持久化。
    assert.equal(comparableMetricPath('src\\Foo.java', ROOT), comparableMetricPath('D:\\WORK\\secret-project\\src\\foo.java', ROOT))
    assert.notEqual(comparableMetricPath('src/Foo.java', ROOT), comparableMetricPath('src/Bar.java', ROOT))
    assert.deepEqual(extractEvidenceFiles('{"evidence":[{"file":"a.java"},{"file":"a.java"},{"file":""}]}'), ['a.java'])
    assert.deepEqual(extractEvidenceFiles('not json'), [])
    // 真实 DSH MCP 结果形态：value 是 { content: [{ type:'text', text:'<brief json>' }] }，不是直接的 brief envelope。
    const mcpValue = { content: [{ type: 'text', text: JSON.stringify({ answer: 'ok', evidence: [{ file: 'src/Foo.java', line: 1 }, { file: 'src/Foo.java', line: 2 }], next: null }) }] }
    assert.deepEqual(extractEvidenceFiles(mcpValue), ['src/Foo.java'])
    assert.deepEqual(extractEvidenceFiles({ structuredContent: { evidence: [{ file: 'src/Bar.java' }] } }), ['src/Bar.java'])
    assert.deepEqual(extractEvidenceFiles({ content: [{ type: 'text', text: 'plain guidance' }, { type: 'text', text: '{"answer":"no evidence"}' }] }), [])
    const raw = readFileSync(join(dir, 'm.json'), 'utf8')
    assert.equal(raw.includes('Foo.java'), false)
    assert.equal(raw.includes('secret-note'), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('metrics：按 trigger:facade:reason 记录提示展示/转化，并区分 facade 错误与成功无证据', () => {
  const dir = freshDir()
  const file = join(dir, 'typed.json')
  try {
    const store = createMetricsStore({ filePath: file, now: () => 1_780_000_000_000 })
    const a = makeAgent('typed-hints')
    const meta = { tracked: true, root: ROOT, toolProfile: 'core', toolLoading: 'eager' }
    store.recordHintShown(step(a, 'grep'), 'jcode_impact', { ...meta, reason: 'references', triggerTool: 'grep' })
    store.recordHintShown(step(a, 'read'), 'jcode_config', { ...meta, reason: 'config', triggerTool: 'read' })
    store.recordHintShown(step(a, 'read'), 'jcode_beans', { ...meta, reason: 'bean', triggerTool: 'read' })
    store.observe(step(a, FACADE('jcode_impact')), { value: { evidence: [{ file: 'src/Foo.java' }] } }, meta)
    // 错误结果计调用/错误，但不计为成功无证据；路由没有待转化提示，不会误记转化。
    store.observe(step(a, FACADE('jcode_routes')), { isError: true, value: { error: 'boom' } }, meta)
    // 成功但 evidence 为空：计一次 facadeNoEvidenceCalls，同时 beans 提示在窗口内被消费。
    store.observe(step(a, FACADE('jcode_beans')), { value: { answer: 'no rows', evidence: [] } }, meta)
    const s = store.snapshot()
    const session = s.sessions[0]
    assert.equal(session.facadeCalls, 3)
    assert.equal(session.facadeErrors, 1)
    assert.equal(session.facadeParamErrors, 0)
    assert.equal(session.facadeServerErrors, 0)
    assert.equal(session.facadeTimeouts, 0)
    assert.equal(session.facadeNoEvidenceCalls, 1)
    assert.equal(session.adoptionEligible, 1)
    assert.deepEqual(session.hintsByType, {
      'grep:jcode_impact:references': { shown: 1, converted: 1 },
      'read:jcode_config:config': { shown: 1, converted: 0 },
      'read:jcode_beans:bean': { shown: 1, converted: 1 },
    })
    const t = s.totals
    assert.equal(t.hintsShown, 3)
    assert.equal(t.hintsConverted, 2)
    assert.equal(t.hintsUnconverted, 1)
    assert.deepEqual(t.byTrigger, {
      grep: { shown: 1, converted: 1 },
      read: { shown: 2, converted: 1 },
    })
    assert.deepEqual(t.byFacade, {
      jcode_impact: { shown: 1, converted: 1 },
      jcode_config: { shown: 1, converted: 0 },
      jcode_beans: { shown: 1, converted: 1 },
    })
    assert.deepEqual(t.byReason, {
      references: { shown: 1, converted: 1 },
      config: { shown: 1, converted: 0 },
      bean: { shown: 1, converted: 1 },
    })
    assert.deepEqual(t.hintsByType, session.hintsByType)
    // 持久化只保留有界的类型桶：未知 reason 归一为 unknown，不保存任意文本。
    store.recordHintShown(step(a, 'read'), 'jcode_config', { ...meta, reason: 'secret-token /tmp/x', triggerTool: 'native_evil' })
    assert.equal('unknown:jcode_config:unknown' in store.snapshot().sessions[0].hintsByType, true)
    assert.equal(readFileSync(file, 'utf8').includes('secret-token'), false)
    assert.deepEqual(createMetricsStore({ filePath: file, now: () => 1_780_000_000_000 }).snapshot().totals, store.snapshot().totals)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('metrics：禁用后停止采集且不再写入、保留已有数据；clear 清空内存与文件；重新启用可恢复', () => {
  const dir = freshDir()
  const file = join(dir, 'm.json')
  try {
    let now = 1_770_000_000_000
    const store = createMetricsStore({ filePath: file, now: () => now })
    const a = makeAgent('disable-session')
    store.observe(step(a, FACADE('jcode_impact')), { value: { evidence: [{ file: 'src/Foo.java' }] } }, { tracked: true, root: ROOT })
    store.recordAuditGenerated(1)
    const before = readFileSync(file, 'utf8')
    store.setEnabled(false)
    assert.equal(store.enabled, false)
    assert.equal(store.beginSession({ sessionId: 'another', toolProfile: 'full', toolLoading: 'on-demand' }), null)
    assert.equal(store.recordHintShown(step(a, 'grep'), 'jcode_impact'), false)
    store.observe(step(a, 'grep'), { value: {} }, { tracked: true, root: ROOT })
    store.observe(step(a, FACADE('jcode_routes')), { value: {} }, { tracked: true, root: ROOT })
    store.observe(step(a, 'read', { file_path: join(ROOT, 'src/Foo.java') }), { value: {} }, { tracked: true, root: ROOT })
    store.recordAuditGenerated(3)
    store.recordAuditFailed()
    store.recordReportOpened()
    now += 1000
    const snap = store.snapshot()
    assert.equal(snap.enabled, false)
    assert.equal(snap.totals.jcodeCalls, 1)
    assert.equal(snap.totals.native.grep, 0)
    assert.equal(snap.totals.hintsShown, 0)
    assert.equal(snap.audits.reportsGenerated, 1)
    assert.equal(readFileSync(file, 'utf8'), before) // 禁用期间不写磁盘（字节级不变）
    // 新实例 enabled:false 时不读取历史用于写入，也不落盘；clear 仍可清理磁盘。
    store.clear()
    assert.equal(existsSync(file), false)
    assert.equal(store.snapshot().totals.sessions, 0)
    assert.deepEqual(store.snapshot().audits, { reportsGenerated: 0, reportsOpened: 0, auditsCompleted: 0, auditsFailed: 0 })
    store.setEnabled(true)
    store.observe(step(a, FACADE('jcode_index')), { value: {} }, { tracked: true, root: ROOT })
    assert.equal(store.snapshot().totals.jcodeCalls, 1)
    assert.equal(existsSync(file), true)
    // 以 enabled:false 启动的 store 不写文件。
    const file2 = join(dir, 'off.json')
    const off = createMetricsStore({ filePath: file2, enabled: false })
    const b = makeAgent('off-session')
    off.observe(step(b, FACADE('jcode_impact')), { value: {} }, { tracked: true, root: ROOT })
    off.recordAuditGenerated(2)
    assert.equal(existsSync(file2), false)
    assert.equal(off.snapshot().totals.jcodeCalls, 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('metrics：会话数与待转化队列有界；计数饱和；损坏/篡改的持久化文件被安全清洗', () => {
  const dir = freshDir()
  const file = join(dir, 'm.json')
  try {
    let now = 1_800_000_000_000
    const store = createMetricsStore({ filePath: file, now: () => now, maxSessions: 3 })
    const agents = []
    for (let i = 0; i < 5; i += 1) {
      now += 100
      const agent = makeAgent(`bounded-${i}`)
      agents.push(agent)
      store.beginSession({ sessionId: agent.session.id, toolProfile: 'core', toolLoading: 'eager' })
    }
    let snap = store.snapshot()
    assert.equal(snap.retention.max_sessions, 3)
    assert.equal(snap.totals.sessions, 3)
    assert.deepEqual(snap.sessions.map((s) => s.session).sort(), [2, 3, 4].map((i) => sessionMetricKey(`bounded-${i}`)).sort())
    now += 100
    store.observe(step(agents[4], FACADE('jcode_impact')), { value: {} }, { tracked: true, root: ROOT })
    assert.equal(store.snapshot().sessions.length, 3)
    // 默认上限常量导出（200）并用于未指定 maxSessions。
    assert.equal(MAX_METRICS_SESSIONS, 200)
    // 篡改文件：多余字段/非法名字/负数/夸大转化率/未知 schema → 被清洗或忽略。
    const bad = {
      schema_version: 1,
      audits: { reportsGenerated: 2, reportsOpened: -1, auditsCompleted: 'x', auditsFailed: 999999999999999999, planted: true },
      sessions: [{
        session: sessionMetricKey('tampered'),
        firstSeenAt: 1, lastSeenAt: 2,
        toolProfile: 'evil', toolLoading: 'eager',
        jcodeCalls: -5, jcodeTools: { jcode_impact: 4, search_symbols: 3, 'bad name': 10, 'mcp__other__health': 7, __proto__: 1 },
        native: { grep: -1, read: 2, write: 9 },
        hintsShown: 1, hintsConverted: 50,
        hintsByType: {
          'grep:jcode_impact:references': { shown: 1, converted: 99 },
          'evil:jcode_impact:references': { shown: 10, converted: 10 },
          'read:jcode_config:config': { shown: 5, converted: 0 },
          'grep:jcode_impact:bad reason': { shown: 1, converted: 0 },
        },
        adoptionEligible: 2, adoptionAdopted: 99,
        evidence: ['src/Leak.java'], secret: 'x',
      }, { session: 'raw-session-id-not-hashed', jcodeCalls: 3 }],
    }
    writeFileSync(file, JSON.stringify(bad))
    const loaded = createMetricsStore({ filePath: file, now: () => now }).snapshot()
    assert.equal(loaded.sessions.length, 1)
    const s = loaded.sessions[0]
    assert.equal(s.toolProfile, 'core') // 非法值回落默认
    assert.equal(s.jcodeTools.jcode_impact, 4)
    assert.equal(s.jcodeTools.search_symbols, 3)
    assert.equal(Object.keys(s.jcodeTools).some((k) => k.includes('bad')), false)
    assert.equal('mcp__other__health' in s.jcodeTools, false)
    assert.deepEqual(s.native, { grep: 0, read: 2 })
    assert.equal(s.hintsConverted <= s.hintsShown, true)
    assert.deepEqual(s.hintsByType, { 'grep:jcode_impact:references': { shown: 1, converted: 1 } })
    assert.equal(s.facadeCalls, 0)
    assert.equal(s.facadeErrors, 0)
    assert.equal(s.facadeParamErrors, 0)
    assert.equal(s.facadeServerErrors, 0)
    assert.equal(s.facadeTimeouts, 0)
    assert.equal(s.facadeNoEvidenceCalls, 0)
    assert.equal(s.adoptionAdopted <= s.adoptionEligible, true)
    assert.equal(JSON.stringify(loaded).includes('Leak.java'), false)
    assert.equal(JSON.stringify(loaded).includes('raw-session-id-not-hashed'), false)
    assert.deepEqual(Object.keys(loaded.audits).sort(), ['auditsCompleted', 'auditsFailed', 'reportsGenerated', 'reportsOpened'])
    assert.equal(loaded.audits.reportsOpened, 0)
    // 未知 schema 或损坏 JSON → 空状态，不抛。
    writeFileSync(file, '{broken')
    assert.equal(createMetricsStore({ filePath: file }).snapshot().totals.sessions, 0)
    writeFileSync(file, JSON.stringify({ schema_version: 99, sessions: [{ session: 'x' }] }))
    assert.equal(createMetricsStore({ filePath: file }).snapshot().totals.sessions, 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('metrics：facade 错误区分参数错误/服务端错误/超时，facadeErrors 保留总量（兼容 -32602 迁移）', () => {
  const dir = freshDir()
  const file = join(dir, 'errors.json')
  try {
    // 纯分类函数：JSON-RPC 错误码与错误文本（含核心迁移前后的 IllegalArgumentException/PROJECT_REQUIRED）。
    assert.equal(classifyFacadeError({ value: {} }), null)
    assert.equal(classifyFacadeError({ isError: true, content: [{ type: 'text', text: JSON.stringify({ jsonrpc: '2.0', error: { code: -32602, message: 'Invalid params' } }) }] }), 'param')
    assert.equal(classifyFacadeError({ isError: true, error: { code: -32602, message: 'No project specified' } }), 'param')
    assert.equal(classifyFacadeError({ isError: true, content: [{ type: 'text', text: '-32603: Tool execution failed: PROJECT_REQUIRED: project is required' }] }), 'param')
    assert.equal(classifyFacadeError({ isError: true, value: { error: '-32603: Tool execution failed: java.lang.IllegalArgumentException: Invalid argument' } }), 'param')
    assert.equal(classifyFacadeError({ isError: true, content: [{ type: 'text', text: '缺少必填参数 project' }] }), 'param')
    assert.equal(classifyFacadeError({ isError: true, error: { code: -32603, message: 'Internal error: boom' } }), 'server')
    assert.equal(classifyFacadeError({ isError: true, content: [{ type: 'text', text: '-32603: Tool execution failed: java.lang.NullPointerException: boom' }] }), 'server')
    assert.equal(classifyFacadeError({ isError: true, value: { error: 'Tool execution failed: java.lang.RuntimeException: boom' } }), 'server')
    assert.equal(classifyFacadeError({ isError: true, value: { error: '访问 JCodeIndex 控制面超时（pid 1，GET /v1/overview）。' } }), 'timeout')
    assert.equal(classifyFacadeError({ isError: true, content: [{ type: 'text', text: 'Request timed out after 4000ms' }] }), 'timeout')
    assert.equal(classifyFacadeError({ isError: true, error: { code: -32000, message: 'AbortError: The operation was aborted' } }), 'timeout')
    // 无法判定的错误仍只计入总量，不臆测归类。
    assert.equal(classifyFacadeError({ isError: true, value: { error: 'boom' } }), 'unknown')
    assert.equal(classifyFacadeError({ isError: true, value: { error: '-32603' } }), 'server')

    const store = createMetricsStore({ filePath: file, now: () => 1_790_000_000_000 })
    const a = makeAgent('facade-error-kinds')
    const meta = { tracked: true, root: ROOT, toolProfile: 'core', toolLoading: 'eager' }
    const results = [
      { isError: true, content: [{ type: 'text', text: JSON.stringify({ jsonrpc: '2.0', error: { code: -32602, message: 'Invalid params' } }) }] },
      { isError: true, content: [{ type: 'text', text: '-32603: Tool execution failed: PROJECT_REQUIRED: project is required' }] },
      { isError: true, value: { error: 'Tool execution failed: java.lang.NullPointerException: boom' } },
      { isError: true, value: { error: '访问 JCodeIndex 控制面超时（pid 1，GET /v1/overview）。' } },
      { isError: true, value: { error: 'boom' } },
    ]
    for (const result of results) store.observe(step(a, FACADE('jcode_routes')), result, meta)
    const session = store.snapshot().sessions[0]
    assert.equal(session.facadeCalls, 5)
    assert.equal(session.facadeErrors, 5)
    assert.equal(session.facadeParamErrors, 2)
    assert.equal(session.facadeServerErrors, 1)
    assert.equal(session.facadeTimeouts, 1)
    assert.equal(session.facadeNoEvidenceCalls, 0)
    assert.equal(session.adoptionEligible, 0)
    const t = store.snapshot().totals
    assert.equal(t.facadeErrors, 5)
    assert.equal(t.facadeParamErrors, 2)
    assert.equal(t.facadeServerErrors, 1)
    assert.equal(t.facadeTimeouts, 1)
    // 细分是总量的子集，未知错误留在总量里（total = param + server + timeout + 未归类）。
    assert.equal(t.facadeParamErrors + t.facadeServerErrors + t.facadeTimeouts <= t.facadeErrors, true)
    // 持久化与重载保持新字段。
    const reloaded = createMetricsStore({ filePath: file, now: () => 1_790_000_000_000 }).snapshot()
    assert.deepEqual(reloaded.totals, store.snapshot().totals)
    assert.equal(readFileSync(file, 'utf8').includes('project is required'), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
