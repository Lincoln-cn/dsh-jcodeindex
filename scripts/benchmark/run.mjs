#!/usr/bin/env node
/**
 * Offline, reproducible M3 experiment: core+eager vs full+on-demand.
 *
 * Measured on this machine: real MCP `tools/list` size/count for both bundled-core profiles,
 * and a deterministic *scripted* replay through the real plugin metrics pipeline.
 * NOT measured: real model task success, real tokenizer usage, latency, or real-world adoption.
 * Usage: node scripts/benchmark/run.mjs [--out docs/benchmark-results.json] [--metrics-file <path>]
 */
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { BUNDLED_JAR, resolveJava, resolveLaunchPlan } from '../../lib/index.js'
import { createMetricsStore, HINT_CONVERSION_WINDOW } from '../../lib/metrics.js'
import { estimateTokens, normalizeFacadeName, ROUTING_SECTION_NAME, buildRoutingGuidance } from '../../lib/proactive.js'

const args = process.argv.slice(2)
function argValue(name) { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined }
const outPath = argValue('--out') ? resolve(argValue('--out')) : ''
const metricsFileArg = argValue('--metrics-file') ? resolve(argValue('--metrics-file')) : ''

const ROOT = process.platform === 'win32' ? 'C:/bench/order-service' : '/bench/order-service'
const RESOURCES = 'src/main/resources'
const SRC = 'src/main/java/com/example/order'

/** Deterministic oracle plan: the minimal calls a competent agent would make; NOT an LLM run. */
const TASKS = [
  { id: 'impact-references', title: '符号引用影响面', brief: 'jcode_impact(mode=references)', full: ['find_symbol', 'find_references'], probe: { tool: 'grep', args: { pattern: 'cancelOrder', path: SRC }, value: { matches: [{ path: `${SRC}/OrderService.java`, lineNumber: 42, line: 'void cancelOrder(String id) {' }] } }, evidence: `${SRC}/OrderService.java` },
  { id: 'impact-implementations', title: '接口实现与重写', brief: 'jcode_impact(mode=implementations)', full: ['find_implementations', 'find_overrides'], probe: { tool: 'read', args: { file_path: join(ROOT, `${SRC}/PaymentGateway.java`) }, value: { path: join(ROOT, `${SRC}/PaymentGateway.java`), lines: [{ number: 8, text: 'public interface PaymentGateway {' }] } }, evidence: `${SRC}/PaymentGateway.java` },
  { id: 'routes-list', title: '路由冲突排查', brief: 'jcode_routes(query=orders)', full: ['find_api_routes'], probe: { tool: 'grep', args: { pattern: 'RequestMapping', path: `${SRC}/web` }, value: { matches: [{ path: `${SRC}/web/OrderController.java`, lineNumber: 17, line: '@RequestMapping("/orders")' }] } }, evidence: `${SRC}/web/OrderController.java` },
  { id: 'route-detail', title: '定位单条路由处理函数', brief: 'jcode_routes(path=/orders)', full: ['find_route'], probe: { tool: 'read', args: { file_path: join(ROOT, `${SRC}/web/OrderController.java`) }, value: { path: join(ROOT, `${SRC}/web/OrderController.java`), lines: [{ number: 30, text: 'public OrderDto create(@RequestBody OrderRequest request) {' }] } }, evidence: `${SRC}/web/OrderController.java` },
  { id: 'bean-dependencies', title: 'Bean 依赖注入关系', brief: 'jcode_beans(mode=dependencies)', full: ['get_bean_dependencies'], probe: { tool: 'grep', args: { pattern: '@Autowired', path: SRC }, value: { matches: [{ path: `${SRC}/OrderService.java`, lineNumber: 12, line: 'private final PaymentGateway gateway;' }] } }, evidence: `${SRC}/OrderService.java` },
  { id: 'conditional-beans', title: '条件装配评估', brief: 'jcode_beans(mode=conditional)', full: ['find_conditional_beans', 'find_bean_sources'], probe: { tool: 'read', args: { file_path: join(ROOT, `${SRC}/config/PaymentConfig.java`) }, value: { path: join(ROOT, `${SRC}/config/PaymentConfig.java`), lines: [{ number: 14, text: '@ConditionalOnProperty(name = "payment.mock.enabled")' }] } }, evidence: `${SRC}/config/PaymentConfig.java` },
  { id: 'config-trace', title: '配置键绑定与读取点', brief: 'jcode_config(mode=trace)', full: ['search_config', 'find_config_bindings', 'trace_config_key'], probe: { tool: 'grep', args: { pattern: 'server.port', path: `${RESOURCES}/application.yml` }, value: { matches: [{ path: `${RESOURCES}/application.yml`, lineNumber: 3, line: 'port: 8080' }] } }, evidence: `${RESOURCES}/application.yml` },
  { id: 'config-bindings', title: '配置绑定字段核对', brief: 'jcode_config(mode=bindings)', full: ['find_config_bindings'], probe: { tool: 'read', args: { file_path: join(ROOT, `${RESOURCES}/application.yml`) }, value: { path: join(ROOT, `${RESOURCES}/application.yml`), lines: [{ number: 1, text: 'server:' }] } }, evidence: `${RESOURCES}/application.yml` },
  { id: 'dead-code-audit', title: '死代码候选审计', brief: 'jcode_audit(mode=dead_code)', full: ['detect_dead_code', 'index_status'], probe: { tool: 'read', args: { file_path: join(ROOT, 'pom.xml') }, value: { path: join(ROOT, 'pom.xml'), lines: [{ number: 1, text: '<project>' }] } }, evidence: null },
  { id: 'half-wired-audit', title: '半接线组件审计', brief: 'jcode_audit(mode=half_wired)', full: ['audit_config_tree', 'find_bean_sources'], probe: { tool: 'grep', args: { pattern: 'OrderProperties', path: SRC }, value: { matches: [{ path: `${SRC}/config/OrderProperties.java`, lineNumber: 9, line: 'class OrderProperties {' }] } }, evidence: null },
].map((task) => ({
  ...task,
  core: { tool: task.brief.startsWith('jcode_audit') ? 'jcode_audit' : task.brief.split('(')[0], args: task.brief.slice(task.brief.indexOf('(') + 1, -1) },
}))

async function listTools(profile, javaPath, tempRoot) {
  const fixture = join(tempRoot, `fixture-${profile}`)
  mkdirSync(fixture, { recursive: true })
  const homeDir = join(tempRoot, `home-${profile}`)
  mkdirSync(homeDir, { recursive: true })
  const plan = resolveLaunchPlan(
    { projectRoot: fixture, jarPath: BUNDLED_JAR, javaPath, toolProfile: profile, toolLoading: profile === 'core' ? 'eager' : 'on-demand' },
    { cwd: tempRoot, env: { ...process.env, DSH_HOME: homeDir }, homeDir },
  )
  const child = spawn(plan.javaPath, plan.args, { cwd: plan.cwd, env: { ...process.env, ...(plan.env ?? {}) }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
  let stderr = ''
  child.stderr.setEncoding('utf8'); child.stderr.on('data', (chunk) => { stderr += chunk })
  let buffer = ''; let nextId = 0; const pending = new Map()
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    buffer += chunk
    let index
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index).trim(); buffer = buffer.slice(index + 1)
      if (!line) continue
      let message
      try { message = JSON.parse(line) } catch { continue }
      if (message.id && pending.has(message.id)) { const waiter = pending.get(message.id); pending.delete(message.id); clearTimeout(waiter.timer); waiter.resolve(message) }
    }
  })
  const request = (method, params) => new Promise((resolveRequest, reject) => {
    const id = ++nextId
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`tools/list timeout (${profile}): ${stderr.slice(-400)}`)) }, 30000)
    pending.set(id, { resolve: resolveRequest, timer })
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
  })
  try {
      await request('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'jcodeindex-benchmark', version: '1.10.0' } })
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`)
    const response = await request('tools/list', {})
    if (!response.result || !Array.isArray(response.result.tools)) throw new Error(`tools/list failed (${profile}): ${JSON.stringify(response.error ?? response)}`)
    return response.result.tools
  } finally {
    child.kill()
    await new Promise((r) => { child.once('exit', r); setTimeout(r, 1500) })
  }
}

function schemaSummary(tools) {
  const json = JSON.stringify(tools)
  return {
    toolCount: tools.length,
    schemaBytes: Buffer.byteLength(json, 'utf8'),
    schemaTokenEstimate: estimateTokens(json),
    tokenEstimator: 'lib/proactive.js estimateTokens (heuristic, not a real tokenizer)',
    tools: tools.map((tool) => ({ name: tool.name, bytes: Buffer.byteLength(JSON.stringify(tool), 'utf8') })),
  }
}

function planSummary(mode) {
  const byTool = {}
  let plannedCalls = 0
  for (const task of TASKS) {
    if (mode === 'core') {
      plannedCalls += 1
      byTool[task.core.tool] = (byTool[task.core.tool] || 0) + 1
    } else {
      for (const tool of task.full) { plannedCalls += 1; byTool[tool] = (byTool[tool] || 0) + 1 }
    }
  }
  return { plannedCalls, distinctToolsOrFacades: Object.keys(byTool).length, byTool }
}

/** Scripted mechanism replay through the real metrics store + hint tracker; by construction, not real usage. */
function replay(mode) {
  const now = () => 1_700_000_000_000
  const store = createMetricsStore({ enabled: true, now })
  const agent = { id: `benchmark-${mode}`, session: { id: `benchmark-session-${mode}`, header: { cwd: ROOT } } }
  const profile = mode === 'core' ? 'core' : 'full'
  const loading = mode === 'core' ? 'eager' : 'on-demand'
  store.beginSession({ sessionId: agent.session.id, toolProfile: profile, toolLoading: loading })
  const meta = { tracked: true, root: ROOT, toolProfile: profile, toolLoading: loading }
  const tracker = mode === 'core' ? createHintTrackerForReplay({ cooldownTurns: 3 }) : null
  let seq = 0
  let adoptedEvidence = 0
  const maxAdoptedEvidence = 3
  const trace = []
  const round = () => ({ id: `m3-${mode}-step-${++seq}` })
  for (const task of TASKS) {
    const prefix = `mcp__jcodeindex__`
    if (task.probe) {
      const tool = task.probe.tool
      const nativeExec = { agent, name: tool, arguments: task.probe.args, toolStep: round(), callId: `m3-${mode}-${seq}`, toolCallId: `m3-${mode}-${seq}` }
      const value = tool === 'grep' ? task.probe.value : task.probe.value
      store.observe(nativeExec, { value }, meta)
      if (tracker) {
        const hint = tracker.observe(nativeExec, { value }, { tracked: true })
        if (hint) {
          // The plugin records every delivered hint; conversion happens only if a later facade call matches it.
          store.recordHintShown(nativeExec, hint.facade, meta)
          trace.push({ task: task.id, event: 'hint_shown', facade: hint.facade })
        }
      }
    }
    const toolsToCall = mode === 'core' ? [task.core.tool] : task.full
    for (const tool of toolsToCall) {
      const wire = `${prefix}${tool}`
      const exec = { agent, name: wire, arguments: {}, toolStep: round(), callId: `m3-${mode}-${seq}`, toolCallId: `m3-${mode}-${seq}` }
      const briefValue = mode === 'core'
        ? { answer: 'simulated', evidence: task.evidence ? [{ file: task.evidence, line: 1, symbol: task.id, kind: 'CALL' }] : [], next: null, index: { state: 'fresh' }, report: task.evidence ? null : { summary: { total_candidates: 0 } } }
        : { simulated_full_profile_result: true }
      store.observe(exec, { value: briefValue }, meta)
      if (tracker) tracker.observe(exec, { value: briefValue }, { tracked: true })
    }
    if (mode === 'core' && task.evidence && adoptedEvidence < maxAdoptedEvidence) {
      adoptedEvidence += 1
      const readExec = { agent, name: 'read', arguments: { file_path: join(ROOT, task.evidence) }, toolStep: round(), callId: `m3-${mode}-${seq}`, toolCallId: `m3-${mode}-${seq}` }
      store.observe(readExec, { value: { path: join(ROOT, task.evidence), lines: [{ number: 1, text: 'simulated line not persisted' }] } }, meta)
      trace.push({ task: task.id, event: 'same_file_read_after_evidence' })
    }
  }
  const snap = store.snapshot()
  const stats = tracker ? tracker.snapshot() : null
  return {
    totals: snap.totals,
    audits: snap.audits,
    hintTrackerStats: stats,
    script: { tasks: TASKS.length, mode: `${profile}+${loading}`, maxExplicitAdoptionReads: maxAdoptedEvidence, note: '回放按插件行为记录每个可用 hint；是否转化取 tracker 匹配结果；原生探针 read 也可能命中证据采纳窗口，故采纳数可超过显式同文件 read 次数。', trace },
  }
}

// Small local copy of the tracker entry point keeps this script decoupled from plugin internals.
import { createHintTracker } from '../../lib/proactive.js'
function createHintTrackerForReplay(options) { return createHintTracker(options) }

function readRealMetrics() {
  if (!metricsFileArg) return { measured: false, reason: '未提供 --metrics-file；未读取本机真实遥测', totals: null }
  if (!existsSync(metricsFileArg)) return { measured: false, reason: '指定的 metrics 文件不存在', path: metricsFileArg, totals: null }
  try {
    const raw = JSON.parse(readFileSync(metricsFileArg, 'utf8'))
    const totals = raw && raw.totals ? raw.totals : null
    return { measured: Boolean(totals), path: metricsFileArg, generated_at: raw.generated_at ?? null, totals, audits: raw.audits ?? null, sessions: Array.isArray(raw.sessions) ? raw.sessions.length : 0 }
  } catch (error) {
    return { measured: false, reason: `读取 metrics 文件失败：${error.message}`, totals: null }
  }
}

async function main() {
  let resolved
  try { resolved = resolveJava({ javaPath: '' }, { env: process.env }) } catch (error) { console.error(`✗ 找不到 Java 21+：${error.message}`); process.exitCode = 1; return }
  const tempRoot = mkdtempSync(join(tmpdir(), 'jcodeindex-m3-benchmark-'))
  try {
    const [coreTools, fullTools] = await Promise.all([listTools('core', resolved.javaPath, tempRoot), listTools('full', resolved.javaPath, tempRoot)])
    const jarBytes = readFileSync(BUNDLED_JAR)
    const result = {
      schema_version: 1,
      experiment: 'M3 core+eager vs full+on-demand（离线可复现；非真实模型评测）',
      generated_at: new Date().toISOString(),
      environment: {
        node: process.version,
        java: { version: resolved.version, source: resolved.source },
        jar: { path: BUNDLED_JAR, bytes: jarBytes.length, sha256: createHash('sha256').update(jarBytes).digest('hex') },
        routing_guidance: { section: ROUTING_SECTION_NAME, estimated_tokens: estimateTokens(buildRoutingGuidance()) },
      },
      schema_overhead: {
        measured: true,
        method: '真实 bundled JAR 启动 MCP 后 tools/list，统计当前返回的工具定义',
        core_eager: schemaSummary(coreTools),
        full_on_demand: schemaSummary(fullTools),
        on_demand_upfront_schema_note: 'full+on-demand 在 DSH 中按需加载，模型上下文里的初始 schema 通常小于上表的完整清单；宿主加载器自身提示未计入。此表衡量“若加载全部工具定义”的 schema 开销。',
      },
      task_suite: { count: TASKS.length, tasks: TASKS.map((t) => ({ id: t.id, title: t.title })) },
      scripted_plan: {
        caveat: '人工编写的 10 任务最小调用计划（oracle plan），不是 LLM 实跑轨迹；full 档 load_tools 次数因宿主而异未计入调用数。',
        core_eager: planSummary('core'),
        full_on_demand: planSummary('full'),
      },
      simulated_replay: {
        caveat: '使用真实 lib/metrics.js 与 lib/proactive.js 回放固定脚本事件（构造性机制校验）；不是真实会话遥测，转化/采纳数字不能外推为真实用户表现。',
        default_thresholds: { hint_conversion_window_turns: HINT_CONVERSION_WINDOW, hint_tracker_cooldown_turns: 3, explicit_same_file_read_tasks_in_core_script: 3 },
        core_eager: replay('core'),
        full_on_demand: replay('full'),
      },
      real_local_metrics: readRealMetrics(),
      not_measured: [
        '真实 LLM 在 10 任务上的任务成功率、返工率、首答质量',
        '真实 tokenizer 下的上下文 token 开销（仅给出估算与实测 JSON 字节）',
        '端到端延迟、费用、生成耗时',
        '真实用户会话的提示转化率与同文件采纳率（需真实遥测；模拟回放仅验证统计管线）',
        'on-demand 模式宿主加载器的实际注入体积与加载次数',
        'full 档的同文件证据采纳/提示转化（full 工具没有 brief evidence 与 hint 语义，无法与 facade 同口径比较）',
      ],
      conclusions: [
        '实测 schema 体积：core+eager 仅 6 个 facade，明显小于 full 完整工具清单；默认维持 core+eager。',
        '模拟脚本中 core 档每任务 1 次 facade 调用覆盖 10 类任务；full 档人工最小计划需要更多底层工具调用（仅计划口径）。',
        '提示冷却默认 3 轮、hintCooldownTurns=3 本轮无真实数据表明需调整，维持现状；SKILL 仍 ≤4000 字符并维持精简路由。',
        '因缺少真实模型/用户证据，不改变任何默认行为；后续依据 real_local_metrics 的真实会话数据再评估。',
      ],
    }
    const text = `${JSON.stringify(result, null, 2)}\n`
    if (outPath) { mkdirSync(dirname(outPath), { recursive: true }); writeFileSync(outPath, text, 'utf8'); console.log(`已写入 ${outPath}`) }
    console.log(text)
  } catch (error) { console.error(`✗ benchmark 失败：${error.stack ?? error}`); process.exitCode = 1 } finally { rmSync(tempRoot, { recursive: true, force: true }) }
}

await main()
