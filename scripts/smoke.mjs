#!/usr/bin/env node
// End-to-end smoke test: launches the real bundled JCodeIndex MCP server (Java 21 stdio)
// on two throwaway sample projects and drives it over JSON-RPC:
//   single-project mode and multi-project mode (generated workspace config).
// Run: npm run smoke
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { BUNDLED_JAR, resolveJava, resolveLaunchPlan } from '../lib/index.js'
import { createCoreControlClient, waitForCoreOverview } from '../lib/core-client.js'

const REQUEST_TIMEOUT_MS = 30_000
const REINDEX_TIMEOUT_MS = 300_000

function writeFixture(root, relativePath, content) {
  const full = join(root, relativePath)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, content, 'utf8')
}

function clip(text, max = 420) {
  const flat = String(text).replace(/\s+/g, ' ')
  return flat.length > max ? `${flat.slice(0, max - 3)}...` : flat
}

/** Minimal JSON-lines MCP client over the server's stdin/stdout. */
function startClient(plan, label) {
  const child = spawn(plan.javaPath, plan.args, {
    cwd: plan.cwd,
    env: { ...process.env },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  })
  let nextId = 1
  let buffer = ''
  let stderr = ''
  let exited = false
  const pending = new Map()
  const notifications = []
  const stray = []

  const exitedPromise = new Promise((resolveExit) => {
    child.once('exit', (code, signal) => {
      exited = true
      for (const waiter of pending.values()) {
        clearTimeout(waiter.timer)
        waiter.reject(new Error(`${label}: JCodeIndex 在请求 ${waiter.method} 完成前退出（code=${code}, signal=${signal}）`))
      }
      pending.clear()
      resolveExit({ code, signal })
    })
    child.once('error', (error) => {
      exited = true
      for (const waiter of pending.values()) {
        clearTimeout(waiter.timer)
        waiter.reject(new Error(`${label}: 无法启动 JCodeIndex：${error.message}`))
      }
      pending.clear()
      resolveExit({ code: null, signal: null, error: error.message })
    })
  })

  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk) => {
    stderr += chunk
    if (stderr.length > 40_000) stderr = stderr.slice(-40_000)
  })
  child.stdin.on('error', () => {})
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    buffer += chunk
    let newline
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).replace(/\r$/, '')
      buffer = buffer.slice(newline + 1)
      if (!line.trim()) continue
      let message
      try {
        message = JSON.parse(line)
      } catch {
        stray.push(line.slice(0, 300))
        continue
      }
      if (message.id !== undefined && pending.has(message.id)) {
        const waiter = pending.get(message.id)
        pending.delete(message.id)
        clearTimeout(waiter.timer)
        if (message.error) {
          waiter.reject(new Error(`${label}: ${waiter.method} 返回 JSON-RPC 错误 ${message.error.code}：${message.error.message}`))
        } else {
          waiter.resolve(message.result)
        }
      } else if (message.method && message.id === undefined) {
        notifications.push(message.method)
      } else {
        stray.push(line.slice(0, 300))
      }
    }
  })

  function request(method, params, timeoutMs = REQUEST_TIMEOUT_MS) {
    return new Promise((resolveRequest, rejectRequest) => {
      if (exited) {
        rejectRequest(new Error(`${label}: 进程已退出，无法发送 ${method}`))
        return
      }
      const id = nextId
      nextId += 1
      const timer = setTimeout(() => {
        pending.delete(id)
        rejectRequest(new Error(`${label}: ${method} 在 ${timeoutMs}ms 内没有响应`))
      }, timeoutMs)
      pending.set(id, { resolve: resolveRequest, reject: rejectRequest, timer, method })
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    })
  }

  function notify(method, params) {
    if (!exited) child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`)
  }

  async function close() {
    if (exited) return
    try {
      child.stdin.end()
    } catch {}
    const timedOut = await Promise.race([
      exitedPromise.then(() => false),
      new Promise((resolveWait) => setTimeout(() => resolveWait(true), 5000)),
    ])
    if (timedOut && !exited) {
      child.kill()
      await Promise.race([
        exitedPromise,
        new Promise((resolveWait) => setTimeout(resolveWait, 5000)),
      ])
    }
  }

  return {
    request,
    notify,
    close,
    notifications,
    stray,
    stderr: () => stderr,
    exitState: () => exitedPromise,
  }
}

async function initialize(client, label) {
  const result = await client.request('initialize', {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'dsh-jcodeindex-smoke', version: '0.7.2' },
  })
  assert.equal(result?.serverInfo?.name, 'java-code-indexer', 'serverInfo.name 应为 java-code-indexer')
  assert.equal(typeof result.serverInfo.version, 'string')
  assert.ok(result.serverInfo.version.length > 0, 'serverInfo.version 不应为空')
  assert.ok(result.capabilities?.tools, 'initialize 应声明 tools 能力')
  client.notify('notifications/initialized', {})
  console.log(`✓ ${label}: initialize 成功（server ${result.serverInfo.name} ${result.serverInfo.version}，protocol ${result.protocolVersion}）`)
}

async function callTool(client, name, args = {}, timeoutMs = REQUEST_TIMEOUT_MS, quiet = false) {
  const result = await client.request('tools/call', { name, arguments: args }, timeoutMs)
  if (result?.isError) {
    const text = result.content?.map((item) => item?.text ?? '').join(' ') ?? ''
    throw new Error(`工具 ${name} 返回 isError：${clip(text)}`)
  }
  const text = result?.content?.find((item) => item?.type === 'text')?.text
  assert.equal(typeof text, 'string', `工具 ${name} 的响应应包含 type=text 的 content`)
  let data
  try {
    data = JSON.parse(text)
  } catch {
    data = text
  }
  const preview = typeof data === 'string' ? data : JSON.stringify(data)
  if (!quiet) console.log(`  ✓ ${name}(${JSON.stringify(args)}) → ${clip(preview)}`)
  return data
}

async function waitForJob(client, jobId, project, timeoutMs = REINDEX_TIMEOUT_MS) {
  const deadline = Date.now() + timeoutMs
  let last = null
  while (Date.now() < deadline) {
    const args = { job_id: jobId, ...(project ? { project } : {}) }
    const status = await callTool(client, 'index_status', args, REQUEST_TIMEOUT_MS, true)
    last = status?.job ?? null
    if (last?.status === 'succeeded') return last
    if (last?.status === 'failed') {
      throw new Error(`索引任务 ${jobId} 失败：${last.error || '未提供错误信息'}`)
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 200))
  }
  throw new Error(`索引任务 ${jobId} 在 ${timeoutMs}ms 内未完成：${clip(JSON.stringify(last))}`)
}

async function reindexWithRetry(client, args) {
  let lastError
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const result = await callTool(client, 'reindex', args, REQUEST_TIMEOUT_MS)
      assert.equal(result?.status, 'accepted', `reindex 应立即返回 accepted：${clip(JSON.stringify(result))}`)
      const jobId = result.job?.job_id
      assert.ok(typeof jobId === 'string' && jobId.length > 0, 'reindex 应返回嵌套 job.job_id')
      const final = await waitForJob(client, jobId, typeof args.project === 'string' ? args.project : '')
      assert.ok(typeof final.files_processed === 'number' && final.files_processed >= 1, `files_processed=${final.files_processed}`)
      assert.ok(typeof final.symbols_count === 'number' && final.symbols_count > 0, `symbols_count=${final.symbols_count}`)
      return { ...final, job_id: jobId }
    } catch (error) {
      lastError = error
      if (attempt < 3) {
        console.warn(`  ! reindex(${JSON.stringify(args)}) 第 ${attempt} 次失败，稍后重试：${clip(error.message)}`)
        await new Promise((resolveWait) => setTimeout(resolveWait, 2000))
      }
    }
  }
  throw lastError
}

const EXPECTED_TOOLS = [
  'complexity_report', 'detect_dead_code', 'find_annotations', 'find_api_routes', 'find_bean_sources',
  'find_by_annotation', 'find_circular_deps', 'find_conditional_beans', 'find_config_bindings', 'find_dependencies',
  'find_implementations', 'find_overrides', 'find_references', 'find_related_tests', 'find_route',
  'find_symbol', 'find_usages', 'get_bean_dependencies', 'get_bean_dependents', 'get_call_graph',
  'get_code_metrics', 'get_file_info', 'get_type_hierarchy', 'health', 'index_status', 'list_modules',
  'list_projects', 'reindex', 'search_all_projects', 'search_code', 'search_config', 'search_symbols', 'trace_config_key',
]
// McpServer.handleToolsList 只在多项目模式（projects.size() > 1）注册这两个工具。
const MULTI_PROJECT_ONLY_TOOLS = ['list_projects', 'search_all_projects']

async function runSingleProject(tempRoot, homeDir, javaPath) {
  const demoDir = join(tempRoot, 'demo')
  writeFixture(demoDir, 'src/main/java/com/example/demo/Greeter.java', [
    'package com.example.demo;',
    '',
    'public interface Greeter {',
    '    String greet(String name);',
    '}',
    '',
  ].join('\n'))
  writeFixture(demoDir, 'src/main/java/com/example/demo/GreeterImpl.java', [
    'package com.example.demo;',
    '',
    'public class GreeterImpl implements Greeter {',
    '    @Override',
    '    public String greet(String name) {',
    '        return format(name);',
    '    }',
    '',
    '    private String format(String name) {',
    '        return "Hello, " + name + "!";',
    '    }',
    '}',
    '',
  ].join('\n'))
  writeFixture(demoDir, 'src/main/java/com/example/demo/Calculator.java', [
    'package com.example.demo;',
    '',
    'public class Calculator {',
    '    public int add(int a, int b) {',
    '        return a + b;',
    '    }',
    '}',
    '',
  ].join('\n'))
  writeFixture(demoDir, 'src/main/resources/application.yml', [
    'server:',
    '  port: 8080',
    'app:',
    '  greeting: hello',
    '',
  ].join('\n'))

  const plan = resolveLaunchPlan(
    { projectRoot: demoDir, jarPath: BUNDLED_JAR, javaPath },
    { cwd: tempRoot, env: { ...process.env, DSH_HOME: homeDir }, homeDir },
  )
  assert.equal(plan.mode, 'single')
  console.log(`✓ 单项目启动计划：java=${plan.javaPath} (${plan.javaVersion}) cwd=${plan.cwd}`)

  const client = startClient(plan, 'single')
  try {
    await initialize(client, 'single')

    const list = await client.request('tools/list', {})
    assert.ok(Array.isArray(list?.tools), 'tools/list 应返回 tools 数组')
    const names = list.tools.map((tool) => tool.name)
    const expectedSingle = EXPECTED_TOOLS.filter((tool) => !MULTI_PROJECT_ONLY_TOOLS.includes(tool))
    assert.equal(names.length, expectedSingle.length, `单项目 tools/list 数量不符：实际 ${names.length}，预期 ${expectedSingle.length}`)
    for (const expected of expectedSingle) assert.ok(names.includes(expected), `单项目 tools/list 缺少工具 ${expected}`)
    for (const tool of list.tools) assert.equal(typeof tool.inputSchema?.type, 'string', `工具 ${tool.name} 应带 inputSchema`)
    console.log(`✓ 单项目 tools/list 返回 ${names.length} 个工具（均为 JCodeIndex 原始名，无 mcp__ 前缀；多项目专属的 ${MULTI_PROJECT_ONLY_TOOLS.join('、')} 不出现）`)

    const health = await callTool(client, 'health')
    assert.equal(health.status, 'ok')
    assert.equal(health.version, '2.6.3')
    assert.equal(health.projects, 1)

    await callTool(client, 'index_status')
    const reindexed = await reindexWithRetry(client, {})
    assert.equal(reindexed.project, 'demo')
    // 2.6.3 的 job 诊断字段：成功任务也可能带 warnings / Java 解析 errors / 待重试 AST 文件，它们是数组且不改变成功状态。
    assert.equal(reindexed.status, 'succeeded')
    assert.ok(Array.isArray(reindexed.warnings), `job.warnings 应为数组：${clip(JSON.stringify(reindexed))}`)
    assert.ok(Array.isArray(reindexed.errors), 'job.errors 应为数组（2.6.3 起含 Java 解析错误）')
    assert.deepEqual(reindexed.ast_usage_pending_files, [], '干净 fixture 不应有 AST 用法提取失败文件')
    assert.deepEqual(reindexed.errors, [], '干净 fixture 不应有 Java 解析错误')
    assert.deepEqual(reindexed.warnings, [], '干净 fixture 不应有解析告警')
    assert.equal(reindexed.status, 'succeeded', 'warnings/待重试字段的存在不改变 job 成功状态')

    const status = await callTool(client, 'index_status')
    assert.ok((status.symbols ?? 0) > 0, `index_status.symbols 应大于 0：${clip(JSON.stringify(status))}`)
    assert.ok((status.files ?? 0) >= 3, `index_status.files 应至少包含 3 个 Java 文件：${status.files}`)
    assert.equal(status.state, 'fresh')
    assert.equal(status.index_format_version, '4')
    // 2.6.3 项目条目新增的 AST 用法证据元数据。
    assert.equal(String(status.ast_usage_version), '1', `ast_usage_version=${status.ast_usage_version}`)
    assert.equal(String(status.ast_usage_expected_version), '1', `ast_usage_expected_version=${status.ast_usage_expected_version}`)
    assert.equal(status.ast_usage_complete, true, `ast_usage_complete=${status.ast_usage_complete}`)
    assert.equal(status.ast_usage_pending_files, 0, `ast_usage_pending_files=${status.ast_usage_pending_files}`)
    assert.ok(Array.isArray(status.ast_usage_pending_sample) && status.ast_usage_pending_sample.length === 0, 'ast_usage_pending_sample 应为空数组')

    const search = await callTool(client, 'search_symbols', { query: 'Greeter' })
    assert.ok(Array.isArray(search.symbols) && search.symbols.length > 0, 'search_symbols 应命中 Greeter 相关符号')
    assert.ok(search.symbols.some((symbol) => String(symbol.name ?? '').includes('Greeter') || String(symbol.qualified_name ?? '').includes('Greeter')))

    const found = await callTool(client, 'find_symbol', { query: 'GreeterImpl' })
    assert.ok(JSON.stringify(found).includes('GreeterImpl'), 'find_symbol 应命中 GreeterImpl')
    const refs = await callTool(client, 'find_references', { symbol_name: 'format', detail: 'full' }, REQUEST_TIMEOUT_MS, true)
    const compactRefs = await callTool(client, 'find_references', { symbol_name: 'format' }, REQUEST_TIMEOUT_MS, true)
    assert.equal(refs.evidence_mode, 'symbol_usages')
    assert.ok(refs.usages_indexed >= 1, `usages_indexed=${refs.usages_indexed}`)
    assert.equal(refs.exact_count, 1)
    assert.equal(refs.ambiguous_count, 0)
    assert.equal(refs.references.length, 1)
    assert.equal(refs.references[0].resolution, 'exact')
    assert.equal(refs.references[0].ambiguous, false)
    assert.equal(refs.references[0].ref_kind, 'CALL')
    assert.ok(typeof refs.references[0].basis === 'string' && refs.references[0].basis.length > 0, 'AST 证据应带 resolution basis')
    assert.match(refs.references[0].context, /format\(name\)/)
    assert.ok(Array.isArray(compactRefs.hint_codes) && compactRefs.hint_codes.includes('see_notice'), 'compact 应返回机器可读提示')
    assert.equal('hint_codes' in refs, false, 'detail:full 应是完整旧输出，不附加 compact 提示')
    const projected = await callTool(client, 'search_symbols', { query: 'Greeter', limit: 2, fields: ['name'] }, REQUEST_TIMEOUT_MS, true)
    assert.ok(Array.isArray(projected.symbols) && projected.symbols.length === 2)
    assert.ok(projected.symbols.every((symbol) => 'name' in symbol && !('annotations' in symbol)), 'fields 应裁剪非身份字段')
    const firstPage = await callTool(client, 'search_symbols', { query: 'Greeter', limit: 1 }, REQUEST_TIMEOUT_MS, true)
    assert.equal(firstPage.returned, 1)
    assert.ok(firstPage.total >= 3, `fixture 应有多个 Greeter 符号：total=${firstPage.total}`)
    assert.equal(firstPage.has_more, true)
    assert.equal(firstPage.next_offset, 1)
    assert.equal(firstPage.stop_reason, 'limit')
    const secondPage = await callTool(client, 'search_symbols', { query: 'Greeter', limit: 1, offset: firstPage.next_offset }, REQUEST_TIMEOUT_MS, true)
    assert.equal(secondPage.offset, 1)
    assert.equal(secondPage.returned, 1)
    assert.notEqual(secondPage.symbols[0].qualified_name, firstPage.symbols[0].qualified_name)
    const deadDefault = await callTool(client, 'detect_dead_code', {}, REQUEST_TIMEOUT_MS, true)
    assert.equal(deadDefault.summary.uncertain_expanded, false)
    assert.equal('uncertain' in deadDefault, false, 'uncertain 默认应折叠为计数')
    assert.equal(deadDefault.summary.usage_status, 'complete', `usage_status=${deadDefault.summary.usage_status}`)
    assert.equal(deadDefault.summary.usage_evidence_complete, true, '证据完整时 usage_evidence_complete 应为 true')
    assert.equal('warning' in deadDefault, false, '证据完整时不应有 usage 不完整 warning')
    const dead = await callTool(client, 'detect_dead_code', { include_uncertain: true, detail: 'full' }, REQUEST_TIMEOUT_MS, true)
    assert.ok(dead.summary.usages_indexed >= 1, `usages_indexed=${dead.summary.usages_indexed}`)
    assert.equal(typeof dead.summary.unresolved_usages, 'number')
    assert.equal(dead.summary.uncertain_expanded, true)
    assert.equal(dead.summary.usage_status, 'complete')
    assert.equal(dead.summary.usage_evidence_complete, true)
    assert.equal(String(dead.summary.ast_usage_version), '1')
    assert.equal(String(dead.summary.ast_usage_expected_version), '1')
    assert.equal(dead.summary.ast_usage_pending_files, 0)
    assert.equal('warning' in dead, false, '证据完整时不应有 warning')
    assert.ok(Array.isArray(dead.uncertain))
    assert.ok(Array.isArray(dead.dead_code) && dead.dead_code.length > 0)
    assert.ok(dead.dead_code.some((item) => item.name === 'Calculator'), '公开 API 无内部引用应作为待复核候选')
    assert.equal(typeof dead.dead_code[0].evidence?.exact_usages, 'number')
    assert.ok(typeof dead.pagination?.dead_code?.next_offset !== 'undefined' || 'has_more' in dead.pagination?.dead_code)
    assert.ok('uncertain' in dead.pagination, '多列表工具应给出各自的分页信息')
    console.log(`✓ 2.6.3 契约通过：format 引用 exact=${refs.references[0].resolution} basis=${refs.references[0].basis}；compact 提示=${compactRefs.hint_codes.join(',')}；分页 next=${firstPage.next_offset}→${secondPage.next_offset}；死代码候选 ${dead.dead_code.length} 个，AST usage=${dead.summary.usages_indexed}，usage_status=${dead.summary.usage_status}/evidence_complete=${dead.summary.usage_evidence_complete}，未展开不确定项默认统计`)

    const progressCount = client.notifications.filter((method) => method === 'notifications/progress').length
    if (client.stray.length > 0) console.warn(`  ! 忽略了 ${client.stray.length} 行非 JSON 输出：${clip(client.stray[0], 120)}`)
    console.log(`✓ 单项目模式通过：索引格式 ${status.index_format_version} fresh，reindex processed=${reindexed.files_processed} 文件, symbols=${reindexed.symbols_count}, 耗时 ${reindexed.duration_ms}ms, progress 通知 ${progressCount} 条`)
  } catch (error) {
    const log = client.stderr().trim()
    if (log) console.error(`--- JCodeIndex stderr（末尾）---\n${clip(log, 3000)}`)
    throw error
  } finally {
    await client.close()
  }
}

async function runMultiProject(tempRoot, homeDir, javaPath) {
  const alphaDir = join(tempRoot, 'alpha')
  const betaDir = join(tempRoot, 'beta')
  writeFixture(alphaDir, 'src/main/java/com/example/alpha/OrderService.java', [
    'package com.example.alpha;',
    '',
    'public class OrderService {',
    '    public String placeOrder(String orderId) {',
    '        return validate(orderId);',
    '    }',
    '',
    '    private String validate(String orderId) {',
    '        return orderId == null ? "" : orderId.trim();',
    '    }',
    '}',
    '',
  ].join('\n'))
  writeFixture(betaDir, 'src/main/java/com/example/beta/InventoryClient.java', [
    'package com.example.beta;',
    '',
    'public class InventoryClient {',
    '    public int stockOf(String sku) {',
    '        return sku == null ? 0 : 1;',
    '    }',
    '}',
    '',
  ].join('\n'))

  const plan = resolveLaunchPlan(
    {
      projects: [{ name: 'alpha', root: alphaDir }, { name: 'beta', root: betaDir }],
      jarPath: BUNDLED_JAR,
      javaPath,
    },
    { cwd: tempRoot, env: { ...process.env, DSH_HOME: homeDir }, homeDir },
  )
  assert.equal(plan.mode, 'multi')
  assert.ok(existsSync(plan.configFile), '多项目 workspace 应生成 .jindexer/config.yaml')
  console.log(`✓ 多项目启动计划：workspace=${plan.workspace}（已生成 config.yaml）`)

  const client = startClient(plan, 'multi')
  try {
    await initialize(client, 'multi')

    const list = await client.request('tools/list', {})
    assert.ok(Array.isArray(list?.tools), 'tools/list 应返回 tools 数组')
    const names = list.tools.map((tool) => tool.name)
    assert.equal(names.length, EXPECTED_TOOLS.length, `多项目 tools/list 数量不符：实际 ${names.length}，预期 ${EXPECTED_TOOLS.length}`)
    for (const expected of EXPECTED_TOOLS) assert.ok(names.includes(expected), `多项目 tools/list 缺少工具 ${expected}`)
    const symbolTool = list.tools.find((tool) => tool.name === 'search_symbols')
    assert.ok(symbolTool?.inputSchema?.properties?.project, '多项目模式下 search_symbols 应带 project 参数')
    console.log(`✓ 多项目 tools/list 返回 ${names.length} 个工具（含 list_projects、search_all_projects，且工具 schema 带 project 参数）`)

    const projects = await callTool(client, 'list_projects')
    assert.equal(projects.total, 2)
    assert.deepEqual(projects.projects.map((project) => project.name).sort(), ['alpha', 'beta'])
    assert.equal(projects.default_project, 'alpha')

    const alphaReindex = await reindexWithRetry(client, { project: 'alpha' })
    assert.equal(alphaReindex.project, 'alpha')
    assert.deepEqual(alphaReindex.ast_usage_pending_files, [], 'alpha 不应有待重试 AST 文件')
    assert.equal(alphaReindex.status, 'succeeded')
    const betaReindex = await reindexWithRetry(client, { project: 'beta' })
    assert.equal(betaReindex.project, 'beta')
    assert.deepEqual(betaReindex.ast_usage_pending_files, [], 'beta 不应有待重试 AST 文件')
    assert.equal(betaReindex.status, 'succeeded')
    // list_projects 的项目条目经 attachIndexReadiness 附带 AST 用法证据子集
    // （ast_usage_version / ast_usage_complete / ast_usage_pending_files）；
    // 期望版本与待重试样例只在 index_status 的完整结构中出现，上面已断言。
    const projectsAfter = await callTool(client, 'list_projects', {}, REQUEST_TIMEOUT_MS, true)
    for (const entry of projectsAfter.projects) {
      assert.equal(String(entry.ast_usage_version), '1', `${entry.name}.ast_usage_version=${entry.ast_usage_version}`)
      assert.equal(entry.ast_usage_complete, true, `${entry.name}.ast_usage_complete=${entry.ast_usage_complete}`)
      assert.equal(entry.ast_usage_pending_files, 0, `${entry.name}.ast_usage_pending_files=${entry.ast_usage_pending_files}`)
    }

    const inAlpha = await callTool(client, 'search_symbols', { project: 'alpha', query: 'OrderService' })
    assert.ok(JSON.stringify(inAlpha).includes('OrderService'), 'alpha 项目应命中 OrderService')
    const inBeta = await callTool(client, 'search_symbols', { project: 'beta', query: 'InventoryClient' })
    assert.ok(JSON.stringify(inBeta).includes('InventoryClient'), 'beta 项目应命中 InventoryClient')
    const crossProject = await callTool(client, 'search_symbols', { project: 'alpha', query: 'InventoryClient' })
    assert.equal(crossProject.total ?? 0, 0, 'project 参数应把查询路由到 alpha，不应命中 beta 的符号')

    console.log('✓ 多项目模式通过：workspace 配置被 JCodeIndex 正确加载，project 参数按项目路由')
  } catch (error) {
    const log = client.stderr().trim()
    if (log) console.error(`--- JCodeIndex stderr（末尾）---\n${clip(log, 3000)}`)
    throw error
  } finally {
    await client.close()
  }
}

async function main() {
  let resolved
  try {
    resolved = resolveJava({ javaPath: '' }, { env: process.env })
  } catch (error) {
    console.error(`✗ 找不到 Java 21+，无法运行 smoke：${error.message}`)
    process.exitCode = 1
    return
  }
  console.log(`JCodeIndex smoke：Java ${resolved.version}（${resolved.javaPath}，来源 ${resolved.source}），jar=${BUNDLED_JAR}`)

  const tempRoot = mkdtempSync(join(tmpdir(), 'dsh-jcodeindex-smoke-'))
  const homeDir = join(tempRoot, 'home')
  mkdirSync(homeDir, { recursive: true })
  try {
    await runSingleProject(tempRoot, homeDir, resolved.javaPath)
    await runMultiProject(tempRoot, homeDir, resolved.javaPath)
console.log('✓ smoke 全部通过（单项目 + 多项目，真实 JCodeIndex 2.6.3 进程）')
  } catch (error) {
    console.error(`✗ smoke 失败：${error.stack ?? error}`)
    process.exitCode = 1
  } finally {
    rmSync(tempRoot, { recursive: true, force: true })
  }
}

await main()
