import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { apply, probeJava } from '../lib/index.js'
import {
  HINT_SOURCE_KIND,
  ROUTING_ORDER,
  ROUTING_SECTION_NAME,
  STATUS_SOURCE_KIND,
  buildRoutingGuidance,
  createHintTracker,
  estimateTokens,
} from '../lib/proactive.js'

function findRealJava() {
  const exe = process.platform === 'win32' ? 'java.exe' : 'java'
  const candidates = [
    process.env.JCODEINDEX_JAVA,
    'D:\\Java\\eclipse-jdk-21.0.7.6\\bin\\java.exe',
    process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', exe) : '',
    'java',
  ].filter(Boolean)
  for (const candidate of candidates) {
    const result = probeJava(candidate)
    if (result.ok && result.major >= 21) return candidate
  }
  return ''
}

const realJava = findRealJava()
const skipNoJava = realJava ? false : '本机未找到 Java 21+ 可执行文件'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitUntil(predicate, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return true
    await sleep(10)
  }
  return predicate()
}

function makeCtx() {
  const state = {
    listeners: new Map(),
    disposers: [],
    skills: 0,
    warn: [],
    info: [],
    mcpDisposed: 0,
    effectLabels: [],
  }
  const logger = {
    info: (message) => state.info.push(String(message)),
    warn: (message) => state.warn.push(String(message)),
    error: (message) => state.warn.push(String(message)),
    debug: () => {},
  }
  const scopeEffect = (fn, label) => {
    state.effectLabels.push(label)
    const dispose = fn()
    if (typeof dispose === 'function') state.disposers.push({ label, dispose })
    return typeof dispose === 'function' ? dispose : () => {}
  }
  const ctx = {
    logger: () => logger,
    effect: scopeEffect,
    on(event, callback) {
      if (!state.listeners.has(event)) state.listeners.set(event, new Set())
      state.listeners.get(event).add(callback)
      return () => {
        state.listeners.get(event)?.delete(callback)
      }
    },
    inject(deps, callback) {
      if (deps.includes('skills')) {
        callback({
          skills: {
            register() {
              state.skills += 1
              return () => {}
            },
          },
        })
      }
      if (deps.includes('settings')) {
        callback({
          effect: scopeEffect,
          settings: { configure: () => () => {} },
        })
      }
    },
    mcpManager: {
      register() {
        return () => {
          state.mcpDisposed += 1
        }
      },
    },
  }
  return { ctx, state }
}

function emit(state, event, payload) {
  for (const callback of [...(state.listeners.get(event) || [])]) callback(payload)
}

function listenersOf(state, event) {
  return [...(state.listeners.get(event) || [])]
}

function disposeAll(state) {
  for (const item of state.disposers.splice(0).reverse()) {
    try {
      item.dispose()
    } catch {
      // teardown errors are not part of these assertions
    }
  }
}

function makeAgent(root) {
  const sections = []
  const injected = []
  const agent = {
    id: `agent-${Math.random().toString(36).slice(2)}`,
    session: { header: { cwd: root } },
    ctx: {
      systemPrompt: {
        section(section) {
          const record = { section, disposed: 0 }
          sections.push(record)
          return () => {
            record.disposed += 1
          }
        },
      },
    },
    inject(message) {
      injected.push(message)
    },
  }
  return { agent, sections, injected }
}

function fixture({ java = true, extraConfig = {}, overviewHandler } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-jcodeindex-m2-'))
  const root = join(dir, 'demo')
  mkdirSync(join(root, 'src', 'main', 'java', 'demo'), { recursive: true })
  if (java) {
    writeFileSync(join(root, 'pom.xml'), '<project></project>\n')
    writeFileSync(
      join(root, 'src', 'main', 'java', 'demo', 'OrderService.java'),
      'package demo;\nclass OrderService {}\n',
    )
  } else {
    writeFileSync(join(root, 'README.md'), '# notes\n')
  }
  const jar = join(dir, 'fake.jar')
  writeFileSync(jar, 'x')
  const dshHome = join(dir, 'dsh-home')
  const rawConfig = {
    projectRoot: root,
    javaPath: realJava,
    jarPath: jar,
    runtimeMode: 'java',
    hintCooldownTurns: extraConfig.hintCooldownTurns ?? 3,
    ...extraConfig,
  }
  const calls = { overview: 0, reindex: 0, refresh: 0 }
  let overview = overviewHandler || (async () => ({
      version: '3.4.1',
    default_project: 'demo',
    projects: [{ name: 'demo', root, state: 'fresh', head_commit: 'abcdef1234567890' }],
  }))
  let refresh = async () => ({
    status: 'accepted',
    decision: 'full_rebuild',
    mode: 'full',
    trigger: 'control_refresh',
    job_id: 'job-warmup-1',
    job: { job_id: 'job-warmup-1', project: 'demo', trigger: 'control_refresh', mode: 'full', state: 'running', status: 'running', phase: 'queued' },
  })
  const coreClient = {
    overview: async (...args) => {
      calls.overview += 1
      return overview(...args)
    },
    refresh: async (_dataDir, options = {}) => {
      calls.refresh += 1
      return refresh(options)
    },
    reindex: async () => {
      calls.reindex += 1
      return { job: { id: 'job-warmup-1', state: 'running' } }
    },
    status: async () => ({}),
    maintenance: async () => ({}),
  }
  const { ctx, state } = makeCtx()
  const options = {
    env: { ...process.env, DSH_HOME: dshHome },
    cwd: dir,
    coreClient,
    controlReadyTimeoutMs: 80,
    indexPollMs: 10,
    indexWaitTimeoutMs: 600,
    ...(overviewHandler ? {} : {}),
  }
  return {
    dir, root, rawConfig, ctx, state, options, calls,
    setOverview(handler) {
      overview = handler
    },
    setRefresh(handler) {
      refresh = handler
    },
    cleanup() {
      disposeAll(state)
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

test('M2 路由规则：仅 Java 工作区 + core 档注入 ≤250 token，可关闭、运行中可撤下，dispose 注销', { skip: skipNoJava }, async () => {
  const f = fixture({ extraConfig: { autoIndex: false } })
  try {
    apply(f.ctx, f.rawConfig, f.options)
    assert.equal(f.state.skills, 1)
    assert.equal(listenersOf(f.state, 'agent/created').length, 1)
    assert.equal(listenersOf(f.state, 'tools/post-execute').length, 1)
    const { agent, sections, injected } = makeAgent(f.root)
    emit(f.state, 'agent/created', { agent })
    assert.equal(sections.length, 1)
    const section = sections[0].section
    assert.equal(section.name, ROUTING_SECTION_NAME)
    assert.equal(section.order, ROUTING_ORDER)
    assert.equal(section.interpolate, false)
    assert.equal(section.text, buildRoutingGuidance('demo'))
    assert.match(section.text, /Workspace project: "demo"/)
    assert.match(section.text, /jcode_impact\(mode:"changes"/)
    assert.ok(estimateTokens(section.text) <= 250, `路由规则估算 ${estimateTokens(section.text)} tokens 应 ≤250`)
    for (const token of ['jcode_impact', 'jcode_routes', 'jcode_beans', 'jcode_config', 'jcode_audit', 'jcode_index', 'grep/read', 'Java']) {
      assert.ok(section.text.includes(token), `路由规则应提到 ${token}`)
    }
    assert.equal(sections[0].disposed, 0)
    assert.equal(injected.length, 0, 'autoIndex:false 时不注入预热状态')

    // 配置热更新关闭 promptGuidance：同一 agent 的 section 应注销；重新打开时再次注入。
    f.rawConfig.promptGuidance = false
    emit(f.state, 'loader/volatile-update')
    assert.equal(sections[0].disposed, 1)
    f.rawConfig.promptGuidance = true
    emit(f.state, 'loader/volatile-update')
    assert.equal(sections.length, 2)
    assert.equal(sections[1].disposed, 0)

    // agent/disposed 注销路由；同一事件之后再次 disposed 不应重复调用。
    emit(f.state, 'agent/disposed', { agent })
    assert.equal(sections[1].disposed, 1)
    assert.equal(sections[0].disposed, 1)

    // 插件卸载：hooks 解绑并注销仍活跃 agent 的 section。
    const second = makeAgent(f.root)
    emit(f.state, 'agent/created', { agent: second.agent })
    assert.equal(second.sections.length, 1)
    const postHandler = listenersOf(f.state, 'tools/post-execute')[0]
    disposeAll(f.state)
    assert.equal(second.sections[0].disposed, 1)
    assert.equal(listenersOf(f.state, 'agent/created').length, 0)
    assert.equal(listenersOf(f.state, 'agent/disposed').length, 0)
    assert.equal(listenersOf(f.state, 'tools/post-execute').length, 0)
    const downstream = { value: { ok: true } }
    const afterUnload = await postHandler(
      { agent: second.agent, name: 'grep', arguments: { pattern: 'OrderService' }, callId: 'u1', toolStep: {} },
      { value: { matches: [{ path: 'src/main/java/demo/OrderService.java', lineNumber: 2, line: 'class OrderService {}' }] } },
      async () => downstream,
    )
    assert.equal(afterUnload, downstream, '卸载后旧 handler 不应再追加提示')
  } finally {
    f.cleanup()
  }
})

test('M2 路由规则：promptGuidance:false、full 档、非 Java 工作区都不注入', { skip: skipNoJava }, async () => {
  for (const [label, cfg, java] of [
    ['promptGuidance:false', { promptGuidance: false, autoIndex: false }, true],
    ['full 档', { toolProfile: 'full', autoIndex: false }, true],
    ['非 Java 工作区', {}, false],
  ]) {
    const f = fixture({ java, extraConfig: cfg })
    try {
      apply(f.ctx, f.rawConfig, f.options)
      const before = f.calls.overview
      const { agent, sections, injected } = makeAgent(f.root)
      emit(f.state, 'agent/created', { agent })
      await sleep(60)
      assert.equal(sections.length, 0, `${label} 不应注入路由规则`)
      assert.equal(injected.length, 0, `${label} 不应注入状态消息`)
      if (!java) {
        assert.equal(f.calls.refresh, 0, '非 Java 工作区不应申请策略刷新')
        assert.equal(f.calls.reindex, 0, '非 Java 工作区不应启动强制索引')
        assert.equal(f.calls.overview, before, '非 Java 工作区不应请求控制面')
      }
    } finally {
      f.cleanup()
    }
  }
})

test('M2 自动预热：就绪时注入一行状态 notice；关闭 autoIndex 后不请求控制面', { skip: skipNoJava }, async () => {
  const f = fixture({})
  try {
    apply(f.ctx, f.rawConfig, f.options)
    const { agent, sections, injected } = makeAgent(f.root)
    emit(f.state, 'agent/created', { agent })
    assert.equal(sections.length, 1)
    const ok = await waitUntil(() => injected.length >= 1)
    assert.equal(ok, true, '应在预热完成后注入状态')
    assert.equal(injected.length, 1)
    const message = injected[0]
    assert.equal(message.role, 'user')
    assert.equal(message.source.kind, STATUS_SOURCE_KIND)
    assert.equal(message.source.form, 'notice')
    assert.ok(message.source.summary.length <= 120)
    assert.equal(Array.isArray(message.content), true)
    assert.equal(message.content[0].type, 'text')
    assert.match(message.content[0].text, /JCodeIndex 已就绪：abcdef12 fresh/)
    assert.equal(f.calls.refresh, 0, '就绪时不应请求策略刷新')
    assert.equal(f.calls.reindex, 0)
  } finally {
    f.cleanup()
  }
  const off = fixture({ extraConfig: { autoIndex: false } })
  try {
    apply(off.ctx, off.rawConfig, off.options)
    await sleep(30)
    const before = off.calls.overview
    const { agent, injected } = makeAgent(off.root)
    emit(off.state, 'agent/created', { agent })
    await sleep(80)
    assert.equal(injected.length, 0)
    assert.equal(off.calls.overview, before)
    assert.equal(off.calls.refresh, 0)
    assert.equal(off.calls.reindex, 0)
  } finally {
    off.cleanup()
  }
})

test('M3 本地度量钩子：插件热重载后既有会话仍计数，不再依赖 agent/created 与内存态；parent:null 视为根调用', { skip: skipNoJava }, async () => {
  const f = fixture({ extraConfig: { autoIndex: false } })
  try {
    // 第一次 apply 模拟旧插件实例：会话已建立；随后清空事件监听模拟宿主卸载旧插件。
    apply(f.ctx, f.rawConfig, f.options)
    const { agent } = makeAgent(f.root)
    agent.session.id = 'session-before-reload'
    emit(f.state, 'agent/created', { agent })
    f.state.listeners.clear()

    // 第二次 apply 模拟插件热重载：宿主不会对既有会话再次触发 agent/created。
    apply(f.ctx, f.rawConfig, f.options)
    const post = listenersOf(f.state, 'tools/post-execute')[0]
    assert.ok(post, '重载后应重新注册 post-execute 钩子')
    const metricsFile = join(f.dir, 'dsh-home', 'jcodeindex', 'metrics.json')
    let before = JSON.parse(readFileSync(metricsFile, 'utf8'))
    assert.equal(before.sessions[0].jcodeCalls, 0)

    const facadeValue = {
      answer: 'ok',
      evidence: [{ file: 'src/main/java/demo/OrderService.java', line: 2, symbol: 'OrderService' }],
      next: null,
    }
    const facadeDownstream = { value: facadeValue, isError: false }
    const facadeResult = await post(
      { agent, name: 'mcp__jcodeindex__jcode_impact', arguments: { name: 'OrderService', summary_only: true }, callId: 'reload-1', rootCallId: 'reload-1', parent: null, toolStep: {} },
      { value: facadeDownstream.value },
      async () => facadeDownstream,
    )
    assert.equal(facadeResult, facadeDownstream, '度量不应改动工具结果')
    assert.equal(facadeResult.additionalContexts, undefined, 'facade 调用本身不注入原生提示')

    let raw = JSON.parse(readFileSync(metricsFile, 'utf8'))
    assert.equal(raw.sessions.length, 1)
    assert.equal(raw.sessions[0].jcodeCalls, 1)
    assert.equal(raw.sessions[0].jcodeTools.jcode_impact, 1)
    assert.ok(raw.sessions[0].jcodeBytes > 0, 'jcode 结果字节数应被统计')
    assert.equal(raw.sessions[0].summaryOnlyCalls, 1)
    assert.equal(raw.sessions[0].hintsShown, 0)
    assert.equal(JSON.stringify(raw).includes('session-before-reload'), false)

    // parent:null 的根调用（宿主可能用 null 表示无父调用）同样计入原生指标；重载后会话态按需恢复，提示也能继续送达。
    const grepDownstream = { value: { matches: [
      { path: 'src/main/java/demo/OrderService.java', lineNumber: 2, line: 'class OrderService {}' },
      { path: 'src/main/java/demo/OrderController.java', lineNumber: 4, line: 'OrderService service;' },
    ] }, isError: false }
    const grepResult = await post(
      { agent, name: 'grep', arguments: { pattern: 'OrderService' }, callId: 'reload-2', rootCallId: 'reload-2', parent: null, toolStep: {} },
      { value: grepDownstream.value },
      async () => grepDownstream,
    )
    assert.equal(grepResult.value, grepDownstream.value, '提示只追加 additionalContexts，不改工具结果')
    assert.equal(grepResult.additionalContexts.length, 1, '重载后首次原生命中应恢复 hint 并计入展示')
    // 真正的嵌套调用（parent 对象）不计入。
    await post(
      { agent, name: 'grep', arguments: { pattern: 'OrderService' }, callId: 'reload-3', parent: { callId: 'outer' }, toolStep: {} },
      { value: grepDownstream.value },
      async () => grepDownstream,
    )
    raw = JSON.parse(readFileSync(metricsFile, 'utf8'))
    assert.equal(raw.sessions[0].native.grep, 1)
    assert.equal(raw.sessions[0].native.read, 0)
    assert.equal(raw.sessions[0].hintsShown, 1)
  } finally {
    f.cleanup()
  }
})

test('M3 本地度量钩子：jcode/原生调用、hint 展示→3 轮内转化、证据文件被 read 采纳；关闭统计后不落盘', { skip: skipNoJava }, async () => {
  const f = fixture({ extraConfig: { hintCooldownTurns: 1 } })
  try {
    apply(f.ctx, f.rawConfig, f.options)
    const { agent, injected } = makeAgent(f.root)
    agent.session.id = 'session-hook-metrics'
    emit(f.state, 'agent/created', { agent })
    await waitUntil(() => injected.length >= 1)
    const post = listenersOf(f.state, 'tools/post-execute')[0]
    const metricsFile = join(f.dir, 'dsh-home', 'jcodeindex', 'metrics.json')
    const grepResult = { value: { matches: [
      { path: 'src/main/java/demo/OrderService.java', lineNumber: 2, line: 'class OrderService {}' },
      { path: 'src/main/java/demo/OrderController.java', lineNumber: 4, line: 'OrderService service;' },
    ] }, isError: false }
    // 第 1 轮：原生 grep 命中 Java → 追加 hint，并计原生调用与展示 1 次。
    const r1 = await post(
      { agent, name: 'grep', arguments: { pattern: 'OrderService' }, callId: 'mm-1', rootCallId: 'mm-1', toolStep: {} },
      { value: grepResult.value },
      async () => grepResult,
    )
    assert.equal(r1.value, grepResult.value)
    assert.equal(r1.additionalContexts.length, 1)
    let raw = JSON.parse(readFileSync(metricsFile, 'utf8'))
    assert.equal(raw.sessions.length, 1)
    assert.equal(raw.sessions[0].toolProfile, 'core')
    assert.equal(raw.sessions[0].toolLoading, 'eager')
    assert.equal(raw.sessions[0].native.grep, 1)
    assert.equal(raw.sessions[0].hintsShown, 1)
    assert.equal(raw.sessions[0].hintsConverted, 0)
    // 第 2 轮：调用目标 facade → 转化 1 次；带 evidence 的 impact 结果产生采纳机会。
    // DSH 规范化后的真实 MCP 结果：value 为 { content: [text blocks] }，brief JSON 在 text 里。
    const facadeBrief = { answer: 'ok', evidence: [{ file: 'src/main/java/demo/OrderService.java', line: 2, symbol: 'OrderService' }], next: null }
    const facadeText = JSON.stringify(facadeBrief)
    const facadeDownstream = { value: { content: [{ type: 'text', text: facadeText }] }, content: [{ type: 'text', text: facadeText }], isError: false }
    const r2 = await post(
      { agent, name: 'mcp__jcodeindex__jcode_impact', arguments: { name: 'OrderService' }, callId: 'mm-2', rootCallId: 'mm-2', toolStep: {} },
      { value: facadeDownstream.value },
      async () => facadeDownstream,
    )
    assert.equal(r2, facadeDownstream)
    raw = JSON.parse(readFileSync(metricsFile, 'utf8'))
    assert.equal(raw.sessions[0].jcodeCalls, 1)
    assert.equal(raw.sessions[0].jcodeTools.jcode_impact, 1)
    assert.equal(raw.sessions[0].hintsConverted, 1)
    assert.equal(raw.sessions[0].adoptionEligible, 1)
    assert.equal(raw.sessions[0].adoptionAdopted, 0)
    // 第 3 轮：原生 read 读取同一文件 → 采纳 +1；读到 @Service 这类 Bean 标记时追加 hint（第 2 次展示）。
    // 仅读到 package/import 或普通 DTO 行现在保持静默，不再因为“打开了 Java 文件”就提示。
    const readDownstream = { value: { path: join(f.root, 'src', 'main', 'java', 'demo', 'OrderService.java'), offset: 1, lines: [{ number: 1, text: 'package demo;' }, { number: 2, text: '@Service' }, { number: 3, text: 'class OrderService {}' }], totalLines: 3 }, isError: false }
    const r3 = await post(
      { agent, name: 'read', arguments: { file_path: join(f.root, 'src', 'main', 'java', 'demo', 'OrderService.java') }, callId: 'mm-3', rootCallId: 'mm-3', toolStep: {} },
      { value: readDownstream.value },
      async () => readDownstream,
    )
    assert.equal(r3.value, readDownstream.value)
    assert.equal(r3.additionalContexts.length, 1)
    // 嵌套调用（parent）不计入任何度量。
    const nestedDownstream = { value: { matches: [] }, isError: false }
    await post(
      { agent, name: 'grep', arguments: { pattern: 'x' }, callId: 'mm-4', rootCallId: 'mm-4', parent: { callId: 'outer' }, toolStep: {} },
      { value: nestedDownstream.value },
      async () => nestedDownstream,
    )
    raw = JSON.parse(readFileSync(metricsFile, 'utf8'))
    assert.equal(raw.sessions[0].native.grep, 1)
    assert.equal(raw.sessions[0].native.read, 1)
    assert.equal(raw.sessions[0].hintsShown, 2)
    assert.equal(raw.sessions[0].hintsConverted, 1)
    assert.equal(raw.sessions[0].adoptionEligible, 1)
    assert.equal(raw.sessions[0].adoptionAdopted, 1)
    assert.equal(raw.sessions[0].jcodeCalls, 1)
    assert.equal(JSON.stringify(raw).includes('session-hook-metrics'), false)
    assert.equal(JSON.stringify(raw).includes('class OrderService'), false)
    assert.equal(JSON.stringify(raw).includes(f.root.replace(/\\/g, '\\\\')), false)
  } finally {
    f.cleanup()
  }

  // proactiveHints 关闭时仍记录调用（core/full 均适用），但不展示提示、不计转化。
  const off = fixture({ java: true, extraConfig: { autoIndex: false, proactiveHints: false, toolProfile: 'full' } })
  try {
    apply(off.ctx, off.rawConfig, off.options)
    const { agent } = makeAgent(off.root)
    agent.session.id = 'session-full-off'
    emit(off.state, 'agent/created', { agent })
    const post = listenersOf(off.state, 'tools/post-execute')[0]
    const downstream = { value: { matches: [
      { path: 'src/main/java/demo/OrderService.java', lineNumber: 2 },
      { path: 'src/main/java/demo/OrderController.java', lineNumber: 4 },
    ] }, isError: false }
    const out = await post(
      { agent, name: 'grep', arguments: { pattern: 'OrderService' }, callId: 'mf-1', rootCallId: 'mf-1', toolStep: {} },
      { value: downstream.value },
      async () => downstream,
    )
    assert.equal(out, downstream)
    const raw = JSON.parse(readFileSync(join(off.dir, 'dsh-home', 'jcodeindex', 'metrics.json'), 'utf8'))
    assert.equal(raw.sessions.length, 1)
    assert.equal(raw.sessions[0].toolProfile, 'full')
    assert.equal(raw.sessions[0].toolLoading, 'on-demand')
    assert.equal(raw.sessions[0].native.grep, 1)
    assert.equal(raw.sessions[0].hintsShown, 0)
  } finally {
    off.cleanup()
  }

  // 关闭统计后不建会话、不计数、不写文件；非 Java/非跟踪工作区的原生调用不进入统计。
  const disabled = fixture({ extraConfig: { autoIndex: false, metricsEnabled: false } })
  try {
    apply(disabled.ctx, disabled.rawConfig, disabled.options)
    const { agent } = makeAgent(disabled.root)
    emit(disabled.state, 'agent/created', { agent })
    const post = listenersOf(disabled.state, 'tools/post-execute')[0]
    const downstream = { value: { matches: [
      { path: 'src/main/java/demo/OrderService.java', lineNumber: 2 },
      { path: 'src/main/java/demo/OrderController.java', lineNumber: 4 },
    ] }, isError: false }
    const out = await post(
      { agent, name: 'grep', arguments: { pattern: 'OrderService' }, callId: 'md-1', rootCallId: 'md-1', toolStep: {} },
      { value: downstream.value },
      async () => downstream,
    )
    assert.equal(out.value, downstream.value)
    assert.equal(out.additionalContexts.length, 1, '统计关闭不影响主动提示')
    assert.equal(existsSync(join(disabled.dir, 'dsh-home', 'jcodeindex', 'metrics.json')), false)
  } finally {
    disabled.cleanup()
  }
})

test('M2 自动预热：重建中先注入提示，就绪后再次注入；控制面失败注入失败原因', { skip: skipNoJava }, async () => {
  const f = fixture({ extraConfig: { hintCooldownTurns: 3 } })
  try {
    apply(f.ctx, f.rawConfig, f.options)
    await sleep(30) // 让启动初始化完成，再切换控制面响应
    let warmupCalls = 0
    f.setOverview(async () => {
      warmupCalls += 1
      const state = warmupCalls === 1 ? 'empty' : 'fresh'
      return {
      version: '3.4.1',
        projects: [{ name: 'demo', root: f.root, state, head_commit: 'abcdef1234567890' }],
      }
    })
    const { agent, injected } = makeAgent(f.root)
    emit(f.state, 'agent/created', { agent })
    const ok = await waitUntil(() => injected.length >= 2)
    assert.equal(ok, true, `应注入重建中与就绪两条状态，实际 ${injected.length} 条`)
    assert.equal(f.calls.refresh, 1, '预热只向核心申请一次策略刷新')
    assert.equal(f.calls.reindex, 0, '自动预热绝不调用强制全量 /v1/reindex')
    assert.match(injected[0].content[0].text, /索引重建中/)
    assert.match(injected[0].content[0].text, /完成后会再次提示/)
    assert.match(injected[1].content[0].text, /JCodeIndex 已就绪：abcdef12 fresh/)
    emit(f.state, 'agent/disposed', { agent })
  } finally {
    f.cleanup()
  }

  const bad = fixture({})
  try {
    apply(bad.ctx, bad.rawConfig, bad.options)
    await sleep(30)
    bad.setOverview(async () => {
      throw new Error('control plane down')
    })
    const { agent, injected } = makeAgent(bad.root)
    emit(bad.state, 'agent/created', { agent })
    const ok = await waitUntil(() => injected.length >= 1)
    assert.equal(ok, true, '失败时应注入原因')
    assert.match(injected[0].content[0].text, /JCodeIndex 自动索引失败/)
    assert.match(injected[0].content[0].text, /control plane down/)
    assert.equal(injected[0].source.kind, STATUS_SOURCE_KIND)
    assert.equal(bad.calls.refresh, 0, '控制面不可用时预热不应发出刷新请求')
    assert.equal(bad.calls.reindex, 0)
    emit(bad.state, 'agent/disposed', { agent })
  } finally {
    bad.cleanup()
  }
})

test('M2 自动预热：冷却按核心 retry_after 有界重试；关闭/人工处理只提示一次且不重试', { skip: skipNoJava }, async () => {
  const cases = [
    {
      name: 'cooldown',
      reply: { status: 'cooldown', decision: 'cooldown', retry_after_ms: 45000, message: '最近刚刷新过' },
      expects: [/自动刷新冷却中/, /约 45 秒后自动重试（第 1\/3 次）/, /手动重建/],
    },
    {
      name: 'disabled',
      reply: { status: 'disabled', decision: 'auto_refresh_disabled', message: 'auto_refresh=false' },
      expects: [/未自动刷新索引/, /auto_refresh=false/, /手动重建/],
    },
    {
      name: 'manual_attention_required',
      reply: { status: 'manual_attention_required', decision: 'manual_attention_required', message: '索引存储损坏，请检查 jcode_index 后修复' },
      expects: [/索引需要人工处理/, /索引存储损坏/],
    },
  ]
  for (const item of cases) {
    const f = fixture({})
    try {
      f.setOverview(async () => ({
        version: '3.4.1',
        default_project: 'demo',
        projects: [{ name: 'demo', root: f.root, state: 'empty', head_commit: 'abcdef1234567890' }],
      }))
      f.setRefresh(async () => item.reply)
      apply(f.ctx, f.rawConfig, f.options)
      await sleep(120) // 启动初始化对 empty 库申请刷新，由核心返回同一裁决
      const { agent, injected } = makeAgent(f.root)
      emit(f.state, 'agent/created', { agent })
      const ok = await waitUntil(() => injected.length >= 1)
      assert.equal(ok, true, `${item.name}: 应注入核心裁决提示`)
      const text = injected[0].content[0].text
      for (const pattern of item.expects) assert.match(text, pattern)
      await sleep(60)
      assert.equal(injected.length, 1, `${item.name}: 只注入一次，不进入等待就绪循环`)
      assert.equal(f.calls.reindex, 0, `${item.name}: 不强制全量重建`)
      assert.equal(f.calls.refresh, 2, `${item.name}: 启动初始化与预热各问核心一次，插件不自行重试`)
      emit(f.state, 'agent/disposed', { agent })
    } finally {
      f.cleanup()
    }
  }
})

test('M2 自动预热：失败后有界退避重试，恢复后补跑就绪并注入恢复提示', { skip: skipNoJava }, async () => {
  const f = fixture({})
  try {
    apply(f.ctx, f.rawConfig, {
      ...f.options,
      autoIndexRetryAttempts: 2,
      autoIndexRetryBaseMs: 10,
      autoIndexRetryMaxMs: 30,
    })
    await sleep(30) // 启动初始化完成后再切换控制面响应
    let overviewCalls = 0
    f.setOverview(async () => {
      overviewCalls += 1
      if (overviewCalls === 1) throw new Error('control plane down')
      return {
        version: '3.4.1',
        projects: [{ name: 'demo', root: f.root, state: 'fresh', head_commit: 'abcdef1234567890' }],
      }
    })
    const { agent, injected } = makeAgent(f.root)
    emit(f.state, 'agent/created', { agent })
    const ok = await waitUntil(() => injected.length >= 2)
    assert.equal(ok, true, `应注入失败与恢复两条状态，实际 ${injected.length} 条`)
    assert.match(injected[0].content[0].text, /JCodeIndex 自动索引失败/)
    assert.match(injected[0].content[0].text, /control plane down/)
    assert.match(injected[0].content[0].text, /自动重试（第 1\/2 次）/)
    assert.match(injected[1].content[0].text, /JCodeIndex 自动索引恢复/)
    assert.match(injected[1].content[0].text, /JCodeIndex 已就绪：abcdef12 fresh/)
    assert.equal(overviewCalls, 2, '首次失败后应自动重试并重新查询控制面')
    assert.equal(f.calls.refresh, 0)
    assert.equal(f.calls.reindex, 0)
    emit(f.state, 'agent/disposed', { agent })
  } finally {
    f.cleanup()
  }
})

test('M2 自动预热：失败重试有上限，达到上限后停止并保留最终失败提示', { skip: skipNoJava }, async () => {
  const f = fixture({})
  try {
    apply(f.ctx, f.rawConfig, {
      ...f.options,
      autoIndexRetryAttempts: 2,
      autoIndexRetryBaseMs: 10,
      autoIndexRetryMaxMs: 20,
    })
    await sleep(30)
    let overviewCalls = 0
    f.setOverview(async () => {
      overviewCalls += 1
      throw new Error('still down')
    })
    const { agent, injected } = makeAgent(f.root)
    emit(f.state, 'agent/created', { agent })
    const ok = await waitUntil(() => injected.length >= 3)
    assert.equal(ok, true, `共 3 次尝试应各注入一条失败提示，实际 ${injected.length} 条`)
    assert.match(injected[0].content[0].text, /自动重试（第 1\/2 次）/)
    assert.match(injected[1].content[0].text, /自动重试（第 2\/2 次）/)
    assert.match(injected[2].content[0].text, /已重试 2 次仍失败，已停止自动重试/)
    for (const message of injected) assert.match(message.content[0].text, /JCodeIndex 自动索引失败/)
    assert.equal(overviewCalls, 3, '初次 + 两次重试后不再发起自动预热')
    const countAfterLimit = overviewCalls
    await sleep(80)
    assert.equal(overviewCalls, countAfterLimit, '达到重试上限后不应再安排退避重试')
    assert.equal(injected.length, 3)
    assert.equal(f.calls.refresh, 0)
    assert.equal(f.calls.reindex, 0)
    emit(f.state, 'agent/disposed', { agent })
  } finally {
    f.cleanup()
  }
})

test('M2 自动预热：cooldown 按 retry_after 自动重试后进入重建并恢复就绪', { skip: skipNoJava }, async () => {
  const f = fixture({})
  try {
    apply(f.ctx, f.rawConfig, {
      ...f.options,
      autoIndexRetryAttempts: 2,
      autoIndexRetryBaseMs: 10,
      autoIndexRetryMaxMs: 20,
    })
    await sleep(30)
    let state = 'empty'
    let refreshCalls = 0
    f.setOverview(async () => ({
      version: '3.4.1',
      default_project: 'demo',
      projects: [{ name: 'demo', root: f.root, state, head_commit: 'abcdef1234567890' }],
    }))
    f.setRefresh(async () => {
      refreshCalls += 1
      if (refreshCalls === 1) {
        return { status: 'cooldown', decision: 'cooldown', retry_after_ms: 20, message: '最近刚刷新过' }
      }
      state = 'indexing'
      setTimeout(() => { state = 'fresh' }, 25)
      return {
        status: 'accepted',
        decision: 'full_rebuild',
        mode: 'full',
        trigger: 'control_refresh',
        job_id: 'job-warmup-1',
        job: { job_id: 'job-warmup-1', project: 'demo', trigger: 'control_refresh', mode: 'full', state: 'running', status: 'running', phase: 'queued' },
      }
    })
    const { agent, injected } = makeAgent(f.root)
    emit(f.state, 'agent/created', { agent })
    const ok = await waitUntil(() => injected.length >= 3)
    assert.equal(ok, true, `应注入冷却、重建中、恢复三条状态，实际 ${injected.length} 条`)
    assert.match(injected[0].content[0].text, /自动刷新冷却中：约 1 秒后自动重试（第 1\/2 次）/)
    assert.match(injected[1].content[0].text, /索引重建中/)
    assert.match(injected[2].content[0].text, /JCodeIndex 自动索引恢复/)
    assert.match(injected[2].content[0].text, /JCodeIndex 已就绪：abcdef12 fresh/)
    assert.equal(refreshCalls, 2, '冷却后应自动重试并只再申请一次刷新')
    assert.equal(f.calls.reindex, 0)
    emit(f.state, 'agent/disposed', { agent })
  } finally {
    f.cleanup()
  }
})

test('M2 自动预热：控制面 control_timeout 前 3 次后恢复并完成索引，不误报三次失败', { skip: skipNoJava }, async () => {
  const f = fixture({})
  try {
    apply(f.ctx, f.rawConfig, {
      ...f.options,
      autoIndexRetryAttempts: 2,
      autoIndexRetryBaseMs: 10,
      autoIndexRetryMaxMs: 20,
    })
    await sleep(30) // 启动初始化完成后再切换控制面响应
    let overviewCalls = 0
    f.setOverview(async () => {
      overviewCalls += 1
      if (overviewCalls <= 3) {
        throw Object.assign(new Error('control_timeout：控制面只读查询超过 3000 ms 未完成（索引写入期间 SQLite 读锁可能被占用）；请稍后重试。'), {
          code: 'CONTROL_OVERLOADED', httpStatus: 503, serviceCode: 'control_timeout', retryable: true, retryAfterMs: 500,
        })
      }
      if (overviewCalls === 4) {
        return {
          version: '3.4.1',
          projects: [{ name: 'demo', root: f.root, state: 'indexing', indexing: true, head_commit: 'abcdef1234567890' }],
        }
      }
      return {
        version: '3.4.1',
        projects: [{ name: 'demo', root: f.root, state: 'fresh', head_commit: 'abcdef1234567890' }],
      }
    })
    const { agent, injected } = makeAgent(f.root)
    emit(f.state, 'agent/created', { agent })
    const ok = await waitUntil(() => injected.length >= 2)
    assert.equal(ok, true, `控制面恢复后应注入繁忙提示与就绪提示，实际 ${injected.length} 条`)
    assert.match(injected[0].content[0].text, /控制面暂时繁忙/)
    assert.match(injected[0].content[0].text, /不会重复提交重建/)
    assert.doesNotMatch(injected[0].content[0].text, /自动索引失败|手动重建/)
    assert.match(injected[1].content[0].text, /JCodeIndex 已就绪：abcdef12 fresh/)
    await sleep(80)
    assert.equal(injected.length, 2, '不得注入三次失败或重试耗尽提示')
    for (const message of injected) {
      assert.doesNotMatch(message.content[0].text, /自动索引失败|已重试 \d+ 次仍失败|手动重建/)
    }
    assert.ok(overviewCalls >= 5, `应轮询越过 control_timeout、indexing 直到 fresh，实际查询 ${overviewCalls} 次`)
    assert.equal(f.calls.refresh, 0, '核心过载期间不得额外申请刷新')
    assert.equal(f.calls.reindex, 0, '自动预热绝不调用强制全量 /v1/reindex')
    emit(f.state, 'agent/disposed', { agent })
  } finally {
    f.cleanup()
  }
})

test('M2 自动预热：核心降级总览（degraded stale 快照）按过载等待，不申请刷新', { skip: skipNoJava }, async () => {
  const f = fixture({})
  try {
    apply(f.ctx, f.rawConfig, {
      ...f.options,
      autoIndexRetryAttempts: 2,
      autoIndexRetryBaseMs: 10,
      autoIndexRetryMaxMs: 20,
    })
    await sleep(30)
    let overviewCalls = 0
    f.setOverview(async () => {
      overviewCalls += 1
      if (overviewCalls <= 2) {
        return {
          version: '3.8.2',
          projects: [{
            name: 'demo', root: f.root, state: 'stale', indexing: false, degraded: true, degraded_reason: 'overview_timeout',
            error: '控制面只读查询暂时超时', job: null, head_commit: 'abcdef1234567890',
          }],
        }
      }
      return {
        version: '3.8.2',
        projects: [{ name: 'demo', root: f.root, state: 'fresh', indexing: false, head_commit: 'abcdef1234567890' }],
      }
    })
    const { agent, injected } = makeAgent(f.root)
    emit(f.state, 'agent/created', { agent })
    const ok = await waitUntil(() => injected.length >= 2)
    assert.equal(ok, true, `降级快照恢复后应注入繁忙提示与就绪提示，实际 ${injected.length} 条`)
    assert.match(injected[0].content[0].text, /控制面暂时繁忙/)
    assert.match(injected[1].content[0].text, /JCodeIndex 已就绪：abcdef12 fresh/)
    await sleep(60)
    assert.equal(injected.length, 2)
    assert.ok(overviewCalls >= 3)
    assert.equal(f.calls.refresh, 0, 'degraded 快照不是 stale 需要重建，不得发出 /v1/refresh')
    assert.equal(f.calls.reindex, 0)
    emit(f.state, 'agent/disposed', { agent })
  } finally {
    f.cleanup()
  }
})

test('M2 自动预热：控制面持续超时仍会在等待上限后结束，不无限轮询', { skip: skipNoJava }, async () => {
  const f = fixture({})
  try {
    apply(f.ctx, f.rawConfig, {
      ...f.options,
      autoIndexRetryAttempts: 1,
      autoIndexRetryBaseMs: 10,
      autoIndexRetryMaxMs: 20,
      indexWaitTimeoutMs: 60,
    })
    await sleep(30)
    f.setOverview(async () => {
      throw Object.assign(new Error('control_timeout：控制面只读查询超过 3000 ms 未完成；请稍后重试。'), {
        code: 'CONTROL_OVERLOADED', httpStatus: 503, serviceCode: 'control_timeout', retryable: true,
      })
    })
    const { agent, injected } = makeAgent(f.root)
    emit(f.state, 'agent/created', { agent })
    const ok = await waitUntil(() => injected.some((message) => /已重试 1 次仍失败，已停止自动重试/.test(message.content[0].text)), 4000)
    assert.equal(ok, true, '持续过载应在有界等待与重试后停止，实际未出现最终失败提示')
    const texts = injected.map((message) => message.content[0].text)
    assert.ok(texts.some((text) => /控制面持续繁忙（等待只读查询恢复超时）/.test(text)), texts.join('\n'))
    assert.ok(texts.some((text) => /自动重试（第 1\/1 次）/.test(text)), texts.join('\n'))
    assert.equal(texts.filter((text) => /已停止自动重试/.test(text)).length, 1, '只保留一条最终停止提示')
    const overviewAfterLimit = f.calls.overview
    await sleep(100)
    assert.equal(f.calls.overview, overviewAfterLimit, '达到上限后不应继续轮询控制面')
    assert.equal(f.calls.refresh, 0)
    assert.equal(f.calls.reindex, 0)
    emit(f.state, 'agent/disposed', { agent })
  } finally {
    f.cleanup()
  }
})

test('M2 自动预热：等待控制面恢复期间 dispose 会中止轮询且不再注入', { skip: skipNoJava }, async () => {
  const f = fixture({})
  try {
    apply(f.ctx, f.rawConfig, {
      ...f.options,
      autoIndexRetryAttempts: 2,
      autoIndexRetryBaseMs: 10,
      autoIndexRetryMaxMs: 20,
      indexWaitTimeoutMs: 600,
      indexPollMs: 15,
    })
    await sleep(30)
    f.setOverview(async () => {
      throw Object.assign(new Error('control_timeout：控制面只读查询超过 3000 ms 未完成'), {
        code: 'CONTROL_OVERLOADED', httpStatus: 503, serviceCode: 'control_timeout', retryable: true,
      })
    })
    const { agent, injected } = makeAgent(f.root)
    emit(f.state, 'agent/created', { agent })
    assert.equal(await waitUntil(() => injected.length >= 1), true, '应进入过载等待并注入一条繁忙提示')
    assert.match(injected[0].content[0].text, /控制面暂时繁忙/)
    // 让 waitForIndex 至少轮询一次后再 dispose
    await waitUntil(() => f.calls.overview >= 3)
    emit(f.state, 'agent/disposed', { agent })
    const overviewAfterDispose = f.calls.overview
    const injectedAfterDispose = injected.length
    await sleep(120)
    assert.equal(f.calls.overview, overviewAfterDispose, 'dispose 后应中止 waitForIndex 轮询')
    assert.equal(injected.length, injectedAfterDispose, '中止后不得再注入失败或结束提示')
    assert.equal(f.calls.refresh, 0)
    assert.equal(f.calls.reindex, 0)
  } finally {
    f.cleanup()
  }
})

test('M2 自动预热：agent dispose 与插件卸载都会清理待触发的重试定时器', { skip: skipNoJava }, async () => {
  const f = fixture({})
  try {
    apply(f.ctx, f.rawConfig, {
      ...f.options,
      autoIndexRetryAttempts: 2,
      autoIndexRetryBaseMs: 80,
      autoIndexRetryMaxMs: 80,
    })
    await sleep(30)
    f.setOverview(async () => {
      throw new Error('control plane down')
    })
    const { agent, injected } = makeAgent(f.root)
    emit(f.state, 'agent/created', { agent })
    assert.equal(await waitUntil(() => injected.length >= 1), true)
    assert.match(injected[0].content[0].text, /自动重试（第 1\/2 次）/)
    const callsBeforeDispose = f.calls.overview
    emit(f.state, 'agent/disposed', { agent })
    await sleep(160)
    assert.equal(f.calls.overview, callsBeforeDispose, 'agent dispose 后不应再触发自动预热重试')
    assert.equal(injected.length, 1)
    assert.equal(f.calls.refresh, 0)
  } finally {
    f.cleanup()
  }

  const g = fixture({})
  try {
    apply(g.ctx, g.rawConfig, {
      ...g.options,
      autoIndexRetryAttempts: 2,
      autoIndexRetryBaseMs: 10,
      autoIndexRetryMaxMs: 20,
    })
    await sleep(30)
    g.setOverview(async () => ({
      version: '3.4.1',
      default_project: 'demo',
      projects: [{ name: 'demo', root: g.root, state: 'empty', head_commit: 'abcdef1234567890' }],
    }))
    g.setRefresh(async () => ({ status: 'cooldown', decision: 'cooldown', retry_after_ms: 80, message: '最近刚刷新过' }))
    const { agent, injected } = makeAgent(g.root)
    emit(g.state, 'agent/created', { agent })
    assert.equal(await waitUntil(() => injected.length >= 1), true)
    assert.match(injected[0].content[0].text, /自动刷新冷却中/)
    const callsBeforeUnload = { ...g.calls }
    disposeAll(g.state) // 模拟插件卸载：effect cleanup 清理等待中的定时器与监听
    await sleep(160)
    assert.deepEqual(g.calls, callsBeforeUnload, '插件卸载后不应再触发冷却重试')
    assert.equal(injected.length, 1)
  } finally {
    g.cleanup()
  }
})

test('M2 后置提示：原生 grep/read 命中 Java/配置时追加一行 hint，节流、记录转化、不改原结果', { skip: skipNoJava }, async () => {
  const tracker = createHintTracker({ cooldownTurns: 2 })
  const f = fixture({ extraConfig: { autoIndex: false, hintCooldownTurns: 2 } })
  try {
    apply(f.ctx, f.rawConfig, { ...f.options, hintTracker: tracker })
    const { agent, injected } = makeAgent(f.root)
    emit(f.state, 'agent/created', { agent })
    assert.equal(injected.length, 0)
    const post = listenersOf(f.state, 'tools/post-execute')[0]
    assert.equal(typeof post, 'function')
    const step = (n) => ({ id: `step-${n}` })
    const grepJava = (n) => ({
      agent, name: 'grep', arguments: { pattern: 'OrderService', path: 'src' },
      callId: `call-${n}`, toolStep: step(n),
    })
    const javaResult = () => ({
      isError: false,
      value: { matches: [
        { path: 'src/main/java/demo/OrderService.java', lineNumber: 2, line: 'class OrderService {}' },
        { path: 'src/main/java/demo/OrderController.java', lineNumber: 4, line: 'OrderService service;' },
      ] },
    })

    // 第 1 轮：grep Java → 追加 jcode_impact 提示；下游给出的已有 additionalContexts 保留。
    const priorMessage = { id: 'prior', role: 'user', content: [{ type: 'text', text: 'earlier context' }] }
    const downstream = { value: javaResult().value, isError: false, additionalContexts: [priorMessage] }
    let nextCalled = 0
    const first = await post(grepJava(1), javaResult(), async () => {
      nextCalled += 1
      return downstream
    })
    assert.deepEqual(f.state.warn, [], '后置提示处理不应产生警告')
    assert.equal(nextCalled, 1)
    assert.notEqual(first, downstream)
    assert.equal(first.value, downstream.value, '原值对象不应被替换或改写')
    assert.equal(first.isError, false)
    assert.equal(downstream.additionalContexts.length, 1, '下游结果对象不应被原地修改')
    assert.equal(first.additionalContexts.length, 2)
    assert.equal(first.additionalContexts[0], priorMessage)
    const hint1 = first.additionalContexts[1]
    assert.equal(hint1.role, 'user')
    assert.equal(hint1.source.kind, HINT_SOURCE_KIND)
    assert.equal(hint1.source.form, 'notice')
    assert.ok(hint1.source.summary.length <= 120)
    assert.match(hint1.content[0].text, /^\[JCodeIndex\] /)
    assert.ok(hint1.content[0].text.includes('mcp__jcodeindex__jcode_impact'))
    assert.equal(/\r?\n/.test(hint1.content[0].text), false, 'hint 应为单行')

    // 第 2 轮：冷却期内 read application.yml 不追加 hint。
    const ymlRead = {
      agent, name: 'read', arguments: { file_path: 'src/main/resources/application.yml' },
      callId: 'call-2', toolStep: step(2),
    }
    const ymlResult = {
      isError: false,
      value: { path: 'src/main/resources/application.yml', lines: [{ number: 1, text: 'server:' }, { number: 2, text: '  port: 8080' }] },
    }
    const downstream2 = { value: ymlResult.value, isError: false }
    const second = await post(ymlRead, ymlResult, async () => downstream2)
    assert.equal(second, downstream2, '冷却期不改写也不追加')

    // 第 3 轮：冷却期已过，read application.yml → jcode_config 提示。
    const downstream3 = { value: ymlResult.value, isError: false }
    const third = await post({ ...ymlRead, callId: 'call-3', toolStep: step(3) }, ymlResult, async () => downstream3)
    assert.equal(third.additionalContexts.length, 1)
    assert.ok(third.additionalContexts[0].content[0].text.includes('mcp__jcodeindex__jcode_config'))
    assert.equal(downstream3.additionalContexts, undefined)

    // 第 4 轮：模型改调 jcode_config（窗口内）→ 计一次转化，本身不再追加 hint。
    const facadeDownstream = { value: { answer: 'ok', evidence: [], next: null, index: {}, truncated: false, report: {} }, isError: false }
    const fourth = await post({
      agent, name: 'mcp__jcodeindex__jcode_config', arguments: { mode: 'trace', config_key: 'server.port' },
      callId: 'call-4', toolStep: step(4),
    }, { value: facadeDownstream.value }, async () => facadeDownstream)
    assert.equal(fourth, facadeDownstream)
    assert.deepEqual(tracker.snapshot(), {
      hintsShown: 2,
      hintsConverted: 1,
      facadeCalls: 1,
      byFacade: {
        jcode_impact: { shown: 1, converted: 0 },
        jcode_config: { shown: 1, converted: 1 },
      },
    })

    // 嵌套调用与 isError 结果都不提示、不计转化；next() 的拒绝/错误结果不被吞掉。
    const nested = await post({ ...grepJava(5), parent: { callId: 'outer' } }, javaResult(), async () => ({ value: 1 }))
    assert.deepEqual(nested, { value: 1 })
    const errored = await post(grepJava(6), { value: { error: 'x' }, isError: true }, async () => ({ isError: true, value: { error: 'x' } }))
    assert.deepEqual(errored, { isError: true, value: { error: 'x' } })
    assert.equal(tracker.snapshot().hintsShown, 2)
    assert.equal(tracker.snapshot().facadeCalls, 1)

    const failure = new Error('downstream failed')
    await assert.rejects(() => post(grepJava(7), javaResult(), async () => { throw failure }), (error) => error === failure)
  } finally {
    f.cleanup()
  }

  const off = fixture({ extraConfig: { autoIndex: false, proactiveHints: false, hintCooldownTurns: 1 } })
  try {
    apply(off.ctx, off.rawConfig, off.options)
    const { agent, injected } = makeAgent(off.root)
    emit(off.state, 'agent/created', { agent })
    assert.equal(injected.length, 0)
    const post = listenersOf(off.state, 'tools/post-execute')[0]
    const downstream = { value: { matches: [
      { path: 'src/main/java/demo/OrderService.java', lineNumber: 1, line: 'class OrderService {}' },
      { path: 'src/main/java/demo/OrderController.java', lineNumber: 3, line: 'OrderService service;' },
    ] }, isError: false }
    const result = await post(
      { agent, name: 'grep', arguments: { pattern: 'OrderService' }, callId: 'off-1', toolStep: {} },
      { value: downstream.value },
      async () => downstream,
    )
    assert.equal(result, downstream, 'proactiveHints:false 时不追加任何提示')
  } finally {
    off.cleanup()
  }
})
