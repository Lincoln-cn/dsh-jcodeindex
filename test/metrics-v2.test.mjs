import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  SUMMARY_DRILLDOWN_WINDOW,
  createMetricsStore,
  wilsonInterval,
} from '../lib/metrics.js'

const ROOT = 'D:/work/secret-project'
const FACADE = (name) => `mcp__jcodeindex__${name}`
let seq = 0

function freshDir() {
  return mkdtempSync(join(tmpdir(), 'dsh-jci-metrics-v2-'))
}

function makeAgent(sessionId, root = ROOT) {
  return { id: `agent-${sessionId}`, session: { id: sessionId, header: { cwd: root } } }
}

function call(agent, name, args, group, result, extra = {}) {
  seq += 1
  return [{ callId: `call-${seq}`, rootCallId: `call-${seq}`, name, arguments: args, agent, toolStep: group }, result, { tracked: true, root: ROOT, ...extra }]
}

test('metrics-v2：summary_only 先摘要与状态类调用不再误计为无证据；摘要后同 facade 非摘要成功调用计一次下钻', () => {
  const dir = freshDir()
  const file = join(dir, 'metrics.json')
  try {
    let now = 1_760_100_000_000
    const store = createMetricsStore({ filePath: file, now: () => now, version: '1.14.0' })
    const a = makeAgent('funnel-session-alpha')
    store.beginSession({ sessionId: a.session.id, toolProfile: 'core', toolLoading: 'eager' })
    const fire = (args) => store.observe(...args)
    const sessionOf = () => store.snapshot().sessions[0]

    // 1: summary_only 成功、无 evidence → 记可下钻摘要，不是无证据。
    const g1 = {}
    fire(call(a, FACADE('jcode_impact'), { summary_only: true }, g1, { value: { answer: '摘要：3 个符号', evidence: [] } }))
    let s = sessionOf()
    assert.equal(s.summaryOnlyCalls, 1)
    assert.equal(s.summaryOnlyFacadeCalls, 1)
    assert.equal(s.summaryOnlyDrilldowns, 0)
    assert.equal(s.facadeNoEvidenceCalls, 0)
    assert.equal(s.adoptionEligible, 0)
    assert.equal(store.snapshot().totals.summaryDrilldownRate, 0)

    // 2: 同 facade 下一轮非摘要成功（带 evidence）→ 计下钻 1，并产生采纳机会。
    const g2 = {}
    fire(call(a, FACADE('jcode_impact'), { name: 'pay' }, g2, { value: { evidence: [{ file: 'src/Foo.java', line: 10, symbol: 'pay' }] } }))
    s = sessionOf()
    assert.equal(s.summaryOnlyDrilldowns, 1)
    assert.equal(s.adoptionEligible, 1)

    // 3: 再来一次摘要（impact），这次不跟同 facade 详情；4: routes 摘要也无跟进。
    const g3 = {}
    fire(call(a, FACADE('jcode_impact'), { summary_only: true }, g3, { value: { evidence: [] } }))
    const g4 = {}
    fire(call(a, FACADE('jcode_routes'), { summary_only: true }, g4, { value: { answer: 'no routes' } }))
    s = sessionOf()
    assert.equal(s.summaryOnlyFacadeCalls, 3)
    assert.equal(s.summaryOnlyDrilldowns, 1) // 未被跟进

    // 5: jcode_index 是状态类 facade（本就不产证据）：计入 facadeInfoCalls，而不是 noEvidence。
    const g5 = {}
    fire(call(a, FACADE('jcode_index'), {}, g5, { value: { answer: 'fresh' } }))

    // 6: 摘要后调用同 facade 但失败（参数错误）：既不算下钻，也不算无证据。
    const g6 = {}
    fire(call(a, FACADE('jcode_impact'), { summary_only: true }, g6, { value: { evidence: [] } }))
    const g7 = {}
    fire(call(a, FACADE('jcode_impact'), {}, g7, { isError: true, value: { error: 'Invalid params: PROJECT_REQUIRED' } }))
    s = sessionOf()
    const summaryBefore = s.summaryOnlyFacadeCalls
    const drillBefore = s.summaryOnlyDrilldowns
    assert.equal(drillBefore, 1)

    // 8: 普通 routes 成功但无 evidence → 计入 noEvidence（且此时 routes 摘要过了窗口/仍可下钻？按窗口规则判定）。
    const g8 = {}
    fire(call(a, FACADE('jcode_routes'), {}, g8, { value: { answer: 'none' } }))

    const snap = store.snapshot()
    s = snap.sessions[0]
    assert.equal(s.facadeErrors, 1)
    assert.equal(s.facadeParamErrors, 1)
    assert.equal(s.facadeInfoCalls, 1)
    assert.equal(s.facadeNoEvidenceCalls, 1)
    assert.equal(s.facadeNoEvidenceByFacade.jcode_routes, 1)
    assert.equal(s.facadeNoEvidenceByFacade.jcode_impact || 0, 0)
    assert.equal(s.facadeCallsByFacade.jcode_impact, 5) // g1/g2/g3/g6 成功 + g7 参数错误
    assert.equal(s.facadeCallsByFacade.jcode_index, 1)
    assert.equal(s.facadeCallsByFacade.jcode_routes, 2)
    assert.equal(s.facadeCalls, 8)
    assert.equal(s.summaryOnlyFacadeCalls, summaryBefore)
    assert.equal(s.summaryOnlyDrilldowns, drillBefore)
    // 下钻窗口 3 轮：g4(routes 摘要, r4) → g5 r5 → g6 r6 → g7 r7(失败不记) → g8 r8 > 4+3 = 7，已过期，所以 routes 详情不再算下钻。
    assert.equal(snap.totals.facadeInfoCalls, 1)
    assert.equal(snap.totals.facadeNoEvidenceCalls, 1)
    assert.equal(snap.totals.summaryOnlyFacadeCalls, 4)
    assert.equal(snap.totals.summaryOnlyDrilldowns, 1)
    assert.equal(snap.totals.summaryDrilldownRate, 0.25)
    assert.deepEqual(snap.totals.facadeNoEvidenceByFacade, { jcode_routes: 1 })
    assert.equal(snap.totals.facadeCallsByFacade.jcode_impact, 5)
    assert.equal(snap.totals.facadeErrorRate, 1 / 8)
    assert.equal(snap.retention.summary_drilldown_window, SUMMARY_DRILLDOWN_WINDOW)
    assert.deepEqual(snap.totals.versions, [{ version: '1.14.0', sessions: 1 }])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('metrics-v2：证据被使用拆成 read / edit / verify 三种信号；超窗与错误不计；verify 需包含信封里的命令', () => {
  const dir = freshDir()
  const file = join(dir, 'metrics.json')
  try {
    let now = 1_760_200_000_000
    const store = createMetricsStore({ filePath: file, now: () => now, version: '1.14.0' })
    const a = makeAgent('adoption-signals')
    const fire = (args) => store.observe(...args)
    const sessionOf = () => store.snapshot().sessions[0]

    // r1: 信封带 verify 命令。
    const ev1 = { value: { answer: 'x', evidence: [{ file: 'src/Foo.java', line: 10, symbol: 'pay' }], verify: ['mvn -o test', { command: 'git diff --stat' }] } }
    fire(call(a, FACADE('jcode_impact'), { name: 'pay' }, {}, ev1))
    assert.equal(sessionOf().adoptionEligible, 1)

    // r2: 原生 read 命中证据文件 → read 采纳。
    fire(call(a, 'read', { file_path: 'src/Foo.java' }, {}, { value: { lines: [{ number: 10, text: 'secret' }] } }))
    let s = sessionOf()
    assert.equal(s.adoptionAdopted, 1)
    assert.equal(s.adoptionUsed, 1)
    assert.equal(s.adoptionEdited, 0)
    assert.equal(s.adoptionVerifyRun, 0)

    // r3: 原生 write 命中证据文件 → edit 信号。
    fire(call(a, 'write', { file_path: join(ROOT, 'src/Foo.java'), content: 'x' }, {}, { value: {} }))
    s = sessionOf()
    assert.equal(s.adoptionEdited, 1)
    assert.equal(s.adoptionUsed, 1) // 仍只算一次「被使用」
    assert.equal(s.adoptionAdopted, 1)

    // r4: shell 命令包含信封 verify 命令 → verify 信号；无关命令不算。
    fire(call(a, 'pwsh', { command: 'cd D:\\work && mvn -o test -Dtest=FooTest' }, {}, { value: { exitCode: 0 } }))
    s = sessionOf()
    assert.equal(s.adoptionVerifyRun, 1)
    fire(call(a, 'pwsh', { command: 'mvn -q -DskipTests package' }, {}, { value: { exitCode: 0 } }))
    assert.equal(sessionOf().adoptionVerifyRun, 1)

    // r5: 第二份证据（窗口从本回合计 3 轮：r5,r6,r7,r8 有效，r9 起过期）。
    fire(call(a, FACADE('jcode_impact'), { name: 'bar' }, {}, { value: { evidence: [{ file: 'src/Bar.java', line: 20 }], verify_commands: ['gradle test'] } }))
    assert.equal(sessionOf().adoptionEligible, 2)
    const filler = () => fire(call(a, FACADE('jcode_index'), {}, {}, { value: { answer: 'fresh' } }))
    filler() // r6
    filler() // r7
    filler() // r8
    // r9 > r5+3：更新的证据已过期，读文件、改文件、跑命令都不再计。
    fire(call(a, 'read', { file_path: 'src/Bar.java' }, {}, { value: { lines: [] } }))
    fire(call(a, 'write', { file_path: 'src/Bar.java', content: 'x' }, {}, { value: {} }))
    fire(call(a, 'pwsh', { command: 'gradle test' }, {}, { value: { exitCode: 0 } }))
    s = sessionOf()
    assert.equal(s.adoptionEligible, 2)
    assert.equal(s.adoptionAdopted, 1)
    assert.equal(s.adoptionEdited, 1)
    assert.equal(s.adoptionVerifyRun, 1)
    assert.equal(s.adoptionUsed, 1)

    // 错误结果不产生「被使用」信号；未命中文件也不算。
    fire(call(a, FACADE('jcode_impact'), { name: 'baz' }, {}, { value: { evidence: [{ file: 'src/Baz.java', line: 30 }], verify: ['dotnet test'] } }))
    fire(call(a, 'write', { file_path: 'src/Baz.java', content: 'x' }, {}, { isError: true, value: { error: 'denied' } }))
    fire(call(a, 'pwsh', { command: 'dotnet test' }, {}, { isError: true, value: { error: 'denied' } }))
    fire(call(a, 'read', { file_path: 'src/Other.java' }, {}, { value: { lines: [] } }))
    fire(call(a, 'grep', { pattern: 'hit' }, {}, { value: { matches: [{ path: 'src/Baz.java', lineNumber: 30 }] } }))
    s = sessionOf()
    assert.equal(s.adoptionEligible, 3)
    assert.equal(s.adoptionUsed, 1)
    assert.equal(s.adoptionAdopted, 1)
    assert.equal(s.adoptionEdited, 1)
    assert.equal(s.adoptionVerifyRun, 1)

    const snap = store.snapshot()
    assert.equal(snap.totals.adoptionEdited, 1)
    assert.equal(snap.totals.adoptionVerifyRun, 1)
    assert.equal(snap.totals.adoptionUsed, 1)
    // Wilson 95%：1/3 → ≈ [0.0615, 0.7924]；样本少，区间很宽（不能把 1/3 当成确定结论）。
    const read = snap.totals.adoptionIntervals.read
    assert.deepEqual(read, wilsonInterval(1, 3))
    assert.equal(read.length, 2)
    assert.ok(read[0] > 0.06 && read[0] < 0.07, `lower=${read[0]}`)
    assert.ok(read[1] > 0.79 && read[1] < 0.80, `upper=${read[1]}`)
    assert.ok(read[0] < 1 / 3 && read[1] > 1 / 3)
    // 三个成功信号目前都是 1/3，因此区间相同；used 同样是 1/3。
    assert.deepEqual(snap.totals.adoptionIntervals.edited, read)
    assert.deepEqual(snap.totals.adoptionIntervals.verifyRun, read)
    assert.deepEqual(snap.totals.adoptionIntervals.used, read)
    // 持久化里只有计数，没有文件路径/命令/正文。
    const persisted = readFileSync(file, 'utf8')
    for (const leaked of ['src/Foo.java', 'src/Bar.java', 'mvn -o test', 'gradle test', 'secret', 'adoption-signals']) {
      assert.equal(persisted.includes(leaked), false, `泄露：${leaked}`)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('metrics-v2：Wilson 区间边界与样本量效应；hints 转化区间跟随 hintsShown/Converted', () => {
  assert.equal(wilsonInterval(0, 0), null)
  assert.equal(wilsonInterval(1, 0), null)
  assert.deepEqual(wilsonInterval(0, 0, 1.96), null)
  const zeroOne = wilsonInterval(0, 1)
  assert.equal(zeroOne[0], 0)
  assert.ok(zeroOne[1] > 0.79 && zeroOne[1] < 0.80)
  const zeroTen = wilsonInterval(0, 10)
  assert.equal(zeroTen[0], 0)
  assert.ok(zeroTen[1] > 0.27 && zeroTen[1] < 0.29)
  // 同样 0% 观测率，样本越多上界越窄。
  assert.ok(zeroTen[1] < zeroOne[1])
  const all = wilsonInterval(5, 5)
  assert.ok(all[0] > 0.5 && all[0] < 0.6)
  assert.equal(all[1], 1)
  const half = wilsonInterval(1, 2)
  assert.ok(half[0] < 0.5 && half[1] > 0.5)
  assert.deepEqual(wilsonInterval(2, 1).length, 2) // 异常入参不抛错

  const dir = freshDir()
  const file = join(dir, 'metrics.json')
  try {
    const store = createMetricsStore({ filePath: file, now: () => 1_760_300_000_000, version: '1.14.0' })
    const a = makeAgent('hint-interval')
    // 展示 2 次 hint，仅转化 1 次。
    const g1 = {}
    seq += 1
    store.recordHintShown({ callId: `call-${seq}`, rootCallId: `call-${seq}`, name: 'grep', arguments: {}, agent: a, toolStep: g1 }, 'jcode_impact', { root: ROOT })
    const g2 = {}
    const g3 = {}
    store.recordHintShown({ callId: 'hint-2', rootCallId: 'hint-2', name: 'read', arguments: {}, agent: a, toolStep: g3 }, 'jcode_routes', { root: ROOT })
    // 一次 impact 成功（带 evidence）→ 转化 impact hint 1 次。
    store.observe(...call(a, FACADE('jcode_impact'), {}, g2, { value: { evidence: [{ file: 'src/Foo.java', line: 1 }] } }))
    const snap = store.snapshot()
    assert.equal(snap.totals.hintsShown, 2)
    assert.equal(snap.totals.hintsConverted, 1)
    assert.ok(snap.totals.hintConversionRate === 0.5)
    const iv = snap.totals.hintsConversionInterval
    assert.equal(iv.length, 2)
    assert.ok(iv[0] > 0.09 && iv[0] < 0.10)
    assert.ok(iv[1] > 0.90 && iv[1] < 0.91)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('metrics-v2：版本归因（firstVersion/lastVersion、versions）与旧文件/篡改字段的安全清洗', () => {
  const dir = freshDir()
  const file = join(dir, 'metrics.json')
  try {
    let now = 1_760_400_000_000
    const g = {}
    const a = makeAgent('versioned-session')
    const store1 = createMetricsStore({ filePath: file, now: () => now, version: '1.14.0' })
    store1.observe(...call(a, FACADE('jcode_impact'), {}, g, { value: { evidence: [{ file: 'src/Foo.java', line: 1 }] } }))
    let s = store1.snapshot().sessions[0]
    assert.equal(s.firstVersion, '1.14.0')
    assert.equal(s.lastVersion, '1.14.0')
    assert.deepEqual(store1.snapshot().totals.versions, [{ version: '1.14.0', sessions: 1 }])
    // 不合法版本号被忽略。
    const badStore = createMetricsStore({ filePath: join(dir, 'bad.json'), now: () => now, version: '<script>' })
    badStore.beginSession({ sessionId: 'bad-version-session', toolProfile: 'core' })
    assert.equal(badStore.snapshot().sessions[0].lastVersion, '')
    assert.deepEqual(badStore.snapshot().totals.versions, [{ version: 'unknown', sessions: 1 }])

    // 升级后同一会话被新版本再次触碰：firstVersion 保留，lastVersion 更新为最新；versions 按 lastVersion 归因。
    now += 60_000
    const store2 = createMetricsStore({ filePath: file, now: () => now, version: '1.15.0' })
    store2.observe(...call(a, 'grep', { pattern: 'x' }, {}, { value: {} }))
    s = store2.snapshot().sessions[0]
    assert.equal(s.firstVersion, '1.14.0')
    assert.equal(s.lastVersion, '1.15.0')
    assert.deepEqual(store2.snapshot().totals.versions, [{ version: '1.15.0', sessions: 1 }])

    // 旧版 metrics 文件里的会话没有版本字段：读取后为 ''，未知归因；后续触碰时补填当前版本，不改 firstVersion 语义之外的东西。
    const legacy = JSON.parse(readFileSync(file, 'utf8'))
    delete legacy.sessions[0].firstVersion
    delete legacy.sessions[0].lastVersion
    writeFileSync(file, JSON.stringify(legacy), 'utf8')
    const store3 = createMetricsStore({ filePath: file, now: () => now, version: '1.15.0' })
    assert.equal(store3.snapshot().sessions[0].firstVersion, '')
    assert.deepEqual(store3.snapshot().totals.versions, [{ version: 'unknown', sessions: 1 }])
    store3.beginSession({ sessionId: a.session.id, toolProfile: 'core' })
    assert.equal(store3.snapshot().sessions[0].firstVersion, '1.15.0')
    assert.equal(store3.snapshot().sessions[0].lastVersion, '1.15.0')

    // 篡改的新字段：越界值被截断，非法桶被丢弃。
    const tampered = JSON.parse(readFileSync(file, 'utf8'))
    Object.assign(tampered.sessions[0], {
      adoptionEligible: 2,
      adoptionAdopted: 1,
      adoptionEdited: 999,
      adoptionVerifyRun: -5,
      adoptionUsed: -1,
      facadeInfoCalls: -3,
      summaryOnlyFacadeCalls: 1,
      summaryOnlyDrilldowns: 80,
      firstVersion: '<script>',
      lastVersion: 'bad version!',
      facadeCallsByFacade: { evil__tool: 10, jcode_impact: 3, __proto__: 2 },
      facadeNoEvidenceByFacade: { jcode_routes: 2, evil: 5 },
    })
    writeFileSync(file, JSON.stringify(tampered), 'utf8')
    const store4 = createMetricsStore({ filePath: file, now: () => now, version: '1.15.0' })
    const snap = store4.snapshot()
    s = snap.sessions[0]
    assert.equal(s.adoptionEligible, 2)
    assert.equal(s.adoptionEdited, 2) // ≤ eligible
    assert.equal(s.adoptionVerifyRun, 0)
    assert.equal(s.adoptionUsed, Math.max(1, s.adoptionAdopted, s.adoptionEdited, s.adoptionVerifyRun))
    assert.equal(s.facadeInfoCalls, 0)
    assert.equal(s.summaryOnlyFacadeCalls, 1)
    assert.equal(s.summaryOnlyDrilldowns, 1)
    assert.equal(s.firstVersion, '')
    assert.equal(s.lastVersion, '')
    assert.deepEqual(s.facadeCallsByFacade, { jcode_impact: 3 })
    assert.deepEqual(s.facadeNoEvidenceByFacade, { jcode_routes: 2 })
    assert.deepEqual(snap.totals.versions, [{ version: 'unknown', sessions: 1 }])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
