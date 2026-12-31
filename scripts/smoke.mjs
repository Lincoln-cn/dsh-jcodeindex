#!/usr/bin/env node
// End-to-end smoke test: launches the real bundled JCodeIndex MCP server (Java 21 stdio)
// on two throwaway sample projects and drives it over JSON-RPC:
//   single-project mode and multi-project mode (generated workspace config).
// Run: npm run smoke
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'

import { BUNDLED_JAR, resolveJava, resolveLaunchPlan } from '../lib/index.js'
import { createCoreControlClient, waitForCoreOverview } from '../lib/core-client.js'
import { auditCliArgs, listReports, readReportText, resolveReportsDir } from '../lib/proactive.js'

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
    // 与插件经 mcpManager 注册时一致：进程环境 + 启动 env（插件会注入 JINDEX_TOOL_PROFILE）。
    env: { ...process.env, ...(plan.env ?? {}) },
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
      clientInfo: { name: 'dsh-jcodeindex-smoke', version: '1.14.0' },
  })
  assert.equal(result?.serverInfo?.name, 'java-code-indexer', 'serverInfo.name 应为 java-code-indexer')
  assert.equal(typeof result.serverInfo.version, 'string')
  assert.ok(result.serverInfo.version.length > 0, 'serverInfo.version 不应为空')
    assert.equal(result.serverInfo.version, '3.9.1', 'serverInfo.version 应为随包核心 3.9.1')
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
  'audit_config_tree', 'complexity_report', 'detect_dead_code', 'find_annotations', 'find_api_routes', 'find_bean_sources',
  'find_by_annotation', 'find_circular_deps', 'find_conditional_beans', 'find_config_bindings', 'find_dependencies',
  'find_implementations', 'find_overrides', 'find_references', 'find_related_tests', 'find_route',
  'find_symbol', 'find_usages', 'get_bean_dependencies', 'get_bean_dependents', 'get_call_graph',
  'get_code_metrics', 'get_file_info', 'get_type_hierarchy', 'health', 'index_status', 'list_modules',
  'list_projects', 'reindex', 'search_all_projects', 'search_code', 'search_config', 'search_symbols', 'trace_config_chain', 'trace_config_key',
]
// McpServer.handleToolsList 只在多项目模式（projects.size() > 1）注册这两个工具。
const MULTI_PROJECT_ONLY_TOOLS = ['list_projects', 'search_all_projects']
// 3.0.0 起插件默认 toolProfile:"core" + toolLoading:"eager"：直接可用、无需 load_tools 的 6 个任务型 facade。
const CORE_FACADE_TOOLS = ['jcode_impact', 'jcode_routes', 'jcode_beans', 'jcode_config', 'jcode_audit', 'jcode_index']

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
  const calculatorRel = 'src/main/java/com/example/demo/Calculator.java'
  const calculatorSource = [
    'package com.example.demo;',
    '',
    'public class Calculator {',
    '    public int add(int a, int b) {',
    '        return a + b;',
    '    }',
    '}',
    '',
  ].join('\n')
  writeFixture(demoDir, calculatorRel, calculatorSource)
  writeFixture(demoDir, 'src/main/resources/application.yml', [
    'server:',
    '  port: 8080',
    'app:',
    '  greeting: hello',
    '',
  ].join('\n'))
  // 2.8.0：Maven 只列项目自身 <dependencies> 的直接依赖；dependencyManagement / exclusions / profiles / 插件依赖都不算。
  writeFixture(demoDir, 'pom.xml', [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<project xmlns="http://maven.apache.org/POM/4.0.0">',
    '  <modelVersion>4.0.0</modelVersion>',
    '  <groupId>com.example</groupId>',
    '  <artifactId>demo</artifactId>',
    '  <version>1.0.0</version>',
    '  <dependencies>',
    '    <dependency>',
    '      <groupId>com.example.deps</groupId>',
    '      <artifactId>direct-runtime</artifactId>',
    '      <version>2.0.0</version>',
    '    </dependency>',
    '    <dependency>',
    '      <groupId>org.junit.jupiter</groupId>',
    '      <artifactId>junit-jupiter</artifactId>',
    '      <version>5.10.2</version>',
    '      <scope>test</scope>',
    '      <exclusions>',
    '        <exclusion>',
    '          <groupId>org.example.excluded</groupId>',
    '          <artifactId>excluded-transitive</artifactId>',
    '        </exclusion>',
    '      </exclusions>',
    '    </dependency>',
    '  </dependencies>',
    '  <dependencyManagement>',
    '    <dependencies>',
    '      <dependency>',
    '        <groupId>org.example.managed</groupId>',
    '        <artifactId>managed-bom-dep</artifactId>',
    '        <version>9.9.9</version>',
    '      </dependency>',
    '    </dependencies>',
    '  </dependencyManagement>',
    '  <profiles>',
    '    <profile>',
    '      <id>extra</id>',
    '      <dependencies>',
    '        <dependency>',
    '          <groupId>org.example.profile</groupId>',
    '          <artifactId>profile-only-dep</artifactId>',
    '          <version>1.1.1</version>',
    '        </dependency>',
    '      </dependencies>',
    '    </profile>',
    '  </profiles>',
    '  <build>',
    '    <plugins>',
    '      <plugin>',
    '        <groupId>org.example.plugin</groupId>',
    '        <artifactId>demo-maven-plugin</artifactId>',
    '        <version>3.0.0</version>',
    '        <dependencies>',
    '          <dependency>',
    '            <groupId>org.example.plugin</groupId>',
    '            <artifactId>plugin-inner-dep</artifactId>',
    '            <version>3.1.0</version>',
    '          </dependency>',
    '        </dependencies>',
    '      </plugin>',
    '    </plugins>',
    '  </build>',
    '</project>',
    '',
  ].join('\n'))
  // 2.8.0：Gradle 旧式命名参数、真实作用域映射（runtimeOnly→runtime、compileOnly→provided、test*→test）
  // 与 gradle.properties 点号变量（${gson.version}）。
  writeFixture(demoDir, 'gradle.properties', [
    'gson.version=2.10.1',
    '',
  ].join('\n'))
  writeFixture(demoDir, 'build.gradle', [
    'plugins {',
    '    id \'java\'',
    '}',
    '',
    'dependencies {',
    '    implementation group: \'com.example.gradle\', name: \'named-args\', version: \'1.2.3\'',
    '    runtimeOnly \'org.example.gradle:runtime-only:2.0.0\'',
    '    compileOnly \'org.example.gradle:compile-only:3.0.0\'',
    '    testImplementation \'org.example.gradle:test-only:4.0.0\'',
    '    implementation "com.example.gradle:property-version:${gson.version}"',
    '}',
    '',
  ].join('\n'))
  // 2.9.0：Ant/Ivy 依赖静态解析（不执行 Ant；conf→scope 为启发式；缺 org 回退 info.organisation；revConstraint 为 rev 的别名）。
  writeFixture(demoDir, 'ivy.xml', [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<ivy-module version="2.0">',
    '  <info organisation="com.example.ivy" module="demo"/>',
    '  <dependencies>',
    '    <dependency org="org.example.ivy" name="ivy-compile" rev="1.0.0" conf="compile->default(compile)"/>',
    '    <dependency org="org.example.ivy" name="ivy-test" rev="2.0.0" conf="test->default(*)"/>',
    '    <dependency org="org.example.ivy" name="ivy-runtime" rev="3.0.0" conf="runtime->default(runtime)"/>',
    '    <dependency org="org.example.ivy" name="ivy-provided" rev="4.0.0" conf="provided->default"/>',
    '    <dependency name="ivy-default-org" revConstraint="5.0.0" classifier="tests"/>',
    '  </dependencies>',
    '</ivy-module>',
    '',
  ].join('\n'))
  // 2.9.0：YAML 同名叶子键各自精确行号（此前可能串行/取错行）。
  writeFixture(demoDir, 'src/main/resources/extra.yml', [
    'first:',
    '  name: alpha',
    'second:',
    '  name: beta',
    'third: 3',
    '',
  ].join('\n'))
  // 2.9.0：.properties UTF-8 BOM、奇数反斜杠续行（行号取逻辑行起始）、=/: /空白分隔、\\uXXXX 转义。
  writeFixture(demoDir, 'src/main/resources/application-demo.properties', [
    '\ufeff# demo properties',
    'first = hello \\',
    '    world',
    'second: 42',
    'third    spaced',
    'unicode = \\u4f60\\u597d',
    '',
  ].join('\n'))
  // 2.9.0：.env 小写 export 前缀、未加引号值保留 #frag/#fff、引号内 # 保留、空值得到 ""。
  writeFixture(demoDir, 'config/demo.env', [
    'export DEMOURI=https://example.test/#frag',
    'DEMOCOLOR=#fff',
    'QUOTEDHASH="#fff" # comment',
    'DEMOEMPTY=',
    '',
  ].join('\n'))
  // 2.7.0 的 git 工作区摘要只在真实 git 仓库里有值；索引目录必须被忽略，否则索引自身的写入会被计入脏文件。
  writeFixture(demoDir, '.gitignore', ['.jindexer/', ''].join('\n'))
  execFileSync('git', ['init', '-q'], { cwd: demoDir, stdio: 'ignore' })
  execFileSync('git', ['add', '-A'], { cwd: demoDir, stdio: 'ignore' })
  execFileSync('git', ['-c', 'user.email=smoke@example.com', '-c', 'user.name=smoke', 'commit', '-q', '-m', 'init'], { cwd: demoDir, stdio: 'ignore' })
  const headShort = execFileSync('git', ['rev-parse', '--short=8', 'HEAD'], { cwd: demoDir, encoding: 'utf8' }).trim()

  const plan = resolveLaunchPlan(
  // 本节验证 full 档的底层 32/34 工具契约；显式选择 full 覆盖插件的 core 默认值。
    { projectRoot: demoDir, jarPath: BUNDLED_JAR, javaPath, toolProfile: 'full' },
    { cwd: tempRoot, env: { ...process.env, DSH_HOME: homeDir }, homeDir },
  )
  assert.equal(plan.mode, 'single')
  assert.equal(plan.env.JINDEX_TOOL_PROFILE, 'full', `full 档启动 env 应注入 JINDEX_TOOL_PROFILE=full：${JSON.stringify(plan.env)}`)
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
    // 2.7.0：33→34 工具，新增 audit_config_tree；detect_dead_code 有 export，但没有两个 include_* 开关（两列表始终返回）。
    const deadTool = list.tools.find((tool) => tool.name === 'detect_dead_code')
    const deadProps = deadTool?.inputSchema?.properties ?? {}
    assert.ok('export' in deadProps, 'detect_dead_code 应支持 2.7.0 的 export 参数')
    assert.ok('include_uncertain' in deadProps, 'detect_dead_code 应保留 include_uncertain 参数')
    assert.equal('include_framework_usage' in deadProps, false, '2.7.0 没有 include_framework_usage 参数（framework_usage 始终返回）')
    assert.equal('include_read_write_asymmetry' in deadProps, false, '2.7.0 没有 include_read_write_asymmetry 参数（read_write_asymmetry 始终返回）')
    const auditTool = list.tools.find((tool) => tool.name === 'audit_config_tree')
    assert.ok(auditTool && auditTool.inputSchema?.type === 'object', '2.7.0 应暴露 audit_config_tree 工具')
    console.log(`✓ 单项目 tools/list 返回 ${names.length} 个工具（均为 JCodeIndex 原始名，无 mcp__ 前缀；多项目专属的 ${MULTI_PROJECT_ONLY_TOOLS.join('、')} 不出现）`)

    const health = await callTool(client, 'health')
    assert.equal(health.status, 'ok')
    assert.equal(health.version, '3.9.1', 'health.version 应为随包核心 3.9.1')
    assert.equal(health.projects, 1)
    const healthStats = Array.isArray(health.project_stats) ? health.project_stats[0] : null
    assert.ok(healthStats, 'health.project_stats 应含项目条目')
    assert.equal(typeof healthStats.index_commit_line, 'string', '2.7.0 health.project_stats[] 应含 index_commit_line')
    assert.equal('index_commit_line' in health, false, 'health 顶层不带 index_commit_line（位于 project_stats[]/index_notice）')
    // 未建索引时工作区摘要为空，核心（Gson）会省略 null 字段：此处不要求四个观测键存在，只确认不会误报就绪。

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
    // 3.8.1 起成员嵌套类符号改为 JVM 二进制名 Outer$Inner，索引格式常量由 4 升到 5；旧格式索引需重建。
    assert.equal(status.index_format_version, '5')
    // 2.6.3 项目条目新增的 AST 用法证据元数据。
    assert.equal(String(status.ast_usage_version), '1', `ast_usage_version=${status.ast_usage_version}`)
    assert.equal(String(status.ast_usage_expected_version), '1', `ast_usage_expected_version=${status.ast_usage_expected_version}`)
    assert.equal(status.ast_usage_complete, true, `ast_usage_complete=${status.ast_usage_complete}`)
    assert.equal(status.ast_usage_pending_files, 0, `ast_usage_pending_files=${status.ast_usage_pending_files}`)
    assert.ok(Array.isArray(status.ast_usage_pending_sample) && status.ast_usage_pending_sample.length === 0, 'ast_usage_pending_sample 应为空数组')
    // 2.7.0 工作区摘要只读观测字段与提交行（git fixture 的干净工作区：建索引与当前摘要一致、脏文件数为 0）。
    // 注意：indexed_worktree_dirty_files 在干净工作区时核心不返回（Gson 省略 null），只断言其缺省或为数字。
    assert.equal(typeof status.index_worktree_digest, 'string', '2.7.0 index_status 应含 index_worktree_digest')
    assert.equal(typeof status.current_worktree_digest, 'string', '2.7.0 index_status 应含 current_worktree_digest')
    assert.equal(status.index_worktree_digest, status.current_worktree_digest, '干净工作区的建索引摘要应与当前一致')
    assert.equal(status.current_worktree_dirty_files, 0, `干净工作区 current_worktree_dirty_files=${status.current_worktree_dirty_files}`)
    assert.ok(status.indexed_worktree_dirty_files == null || typeof status.indexed_worktree_dirty_files === 'number', 'indexed_worktree_dirty_files 应为数字或被核心省略')
    assert.equal(typeof status.index_commit_line, 'string', '2.7.0 index_status 应含 index_commit_line')
    assert.ok(status.index_commit_line.includes('索引对应提交'), `index_commit_line 文案不符：${status.index_commit_line}`)
    assert.ok(status.index_commit_line.includes(headShort), `index_commit_line 应包含当前 HEAD 短 SHA ${headShort}：${status.index_commit_line}`)
    assert.ok(!status.index_commit_line.includes('索引状态 stale'), `干净工作区不应提示 stale：${status.index_commit_line}`)
    // 2.7.0 health.project_stats[] 在已建索引后带同一组工作区观测字段。
    const healthAfter = await callTool(client, 'health')
    const healthAfterStats = Array.isArray(healthAfter.project_stats) ? healthAfter.project_stats[0] : null
    assert.ok(healthAfterStats, 'health.project_stats 应含项目条目')
    for (const key of ['index_worktree_digest', 'current_worktree_digest', 'current_worktree_dirty_files']) {
      assert.ok(key in healthAfterStats, `2.7.0 health.project_stats[] 应含 ${key}`)
    }
    assert.equal(healthAfterStats.index_worktree_digest, healthAfterStats.current_worktree_digest, 'health 干净工作区摘要应一致')
    assert.equal(healthAfterStats.current_worktree_dirty_files, 0, `health 干净工作区 current_worktree_dirty_files=${healthAfterStats.current_worktree_dirty_files}`)
    assert.equal(typeof healthAfterStats.index_commit_line, 'string', '2.7.0 health.project_stats[] 应含 index_commit_line')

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
    // 2.7.0：framework_usage/read_write_asymmetry 始终返回数组（不是死代码候选），并带各自的 summary 与分页。
    assert.ok(Array.isArray(deadDefault.framework_usage), 'framework_usage 应始终返回数组')
    assert.ok(Array.isArray(deadDefault.read_write_asymmetry), 'read_write_asymmetry 应始终返回数组')
    assert.equal(typeof deadDefault.summary.framework_usage_total, 'number', 'summary.framework_usage_total 应为数字')
    assert.ok(deadDefault.summary.framework_usage_by_reason && typeof deadDefault.summary.framework_usage_by_reason === 'object', 'summary.framework_usage_by_reason 应为对象')
    assert.equal(typeof deadDefault.summary.read_write_asymmetry_total, 'number', 'summary.read_write_asymmetry_total 应为数字')
    assert.ok(deadDefault.pagination?.framework_usage && deadDefault.pagination?.read_write_asymmetry, '两个新列表应有各自分页信息')
    assert.equal(typeof deadDefault.index_commit_line, 'string', '普通查询结果应带 2.7.0 的 index_commit_line')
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
    const deadItem = dead.dead_code.find((item) => item.name === 'Calculator')
    assert.equal(typeof deadItem.confidence_reason, 'string', '候选应带 2.7.0 的 confidence_reason 说明文字')
    assert.ok(Array.isArray(deadItem.verify_commands) && deadItem.verify_commands.length === 2, '候选应带两条 verify_commands')
    assert.ok(deadItem.verify_commands.every((cmd) => /^git grep -n -F /.test(cmd)), `verify_commands 应是 git grep 命令：${clip(JSON.stringify(deadItem.verify_commands))}`)
    assert.equal(typeof deadItem.evidence?.prod_refs, 'number', 'evidence 应含 2.7.0 的 prod_refs')
    assert.equal(typeof deadItem.evidence?.test_refs, 'number', 'evidence 应含 2.7.0 的 test_refs')
    // last_test 无测试证据时为 null，核心（Gson）会省略该字段：undefined 同样表示“无最近测试”。
    assert.ok(deadItem.evidence?.last_test == null || typeof deadItem.evidence?.last_test === 'string', 'evidence.last_test 应为字符串、null 或省略')
    for (const item of [...dead.uncertain, ...dead.framework_usage]) {
      assert.equal(typeof item.confidence_reason, 'string', `条目 ${item.qualified_name ?? item.name} 应带 confidence_reason`)
      assert.ok(Array.isArray(item.verify_commands), `条目 ${item.qualified_name ?? item.name} 应带 verify_commands`)
    }
    assert.ok(typeof dead.pagination?.dead_code?.next_offset !== 'undefined' || 'has_more' in dead.pagination?.dead_code)
    assert.ok('uncertain' in dead.pagination, '多列表工具应给出各自的分页信息')
    assert.ok('framework_usage' in dead.pagination && 'read_write_asymmetry' in dead.pagination, '四列表工具应给出各自的分页信息')
    // export:true 写完整报告文件并返回 export 回执（不改变原列表语义）。
    const exported = await callTool(client, 'detect_dead_code', { limit: 1, export: true }, REQUEST_TIMEOUT_MS, true)
    assert.ok(exported.export && typeof exported.export.file === 'string' && exported.export.file.length > 0, `export 应返回 file：${clip(JSON.stringify(exported.export))}`)
    assert.ok(existsSync(exported.export.file), `export.file 应真实存在：${exported.export.file}`)
    assert.equal(exported.export.bytes, statSync(exported.export.file).size, 'export.bytes 应与文件大小一致')
    assert.ok(exported.export.lists && ['dead_code', 'uncertain', 'framework_usage', 'read_write_asymmetry'].every((key) => typeof exported.export.lists[key] === 'number'), 'export.lists 应给出四个列表的条数')
    assert.equal(typeof exported.export.relative_path, 'string', 'export.relative_path 应为字符串')
    assert.equal(typeof exported.export.hint, 'string', 'export.hint 应为字符串')
    // 2.7.0：audit_config_tree 全量配置树静态审计（application.yml 的 server.port/app.greeting 无绑定）。
    const audit = await callTool(client, 'audit_config_tree', { detail: 'full' }, REQUEST_TIMEOUT_MS, true)
    assert.ok(Array.isArray(audit.unbound_config_keys) && audit.unbound_config_keys.length >= 1, `audit_config_tree 应列出未绑定配置键：${clip(JSON.stringify(audit.summary))}`)
    assert.ok(Array.isArray(audit.bound_but_unread_fields), 'bound_but_unread_fields 应为数组')
    assert.equal(typeof audit.summary?.unbound_config_keys_total, 'number', 'audit summary 应含 unbound_config_keys_total')
    assert.equal(typeof audit.summary?.bound_but_unread_fields_total, 'number', 'audit summary 应含 bound_but_unread_fields_total')
    assert.ok(audit.summary.unbound_config_keys_total >= audit.summary.unbound_config_keys_returned, 'unbound total 应不小于 returned')
    assert.equal(typeof audit.coverage, 'string', 'audit 应返回 coverage 限制说明')
    assert.equal(typeof audit.notice, 'string', 'audit 应返回静态候选 notice')
    assert.ok(audit.pagination?.unbound_config_keys && audit.pagination?.bound_but_unread_fields, 'audit 两个列表应有各自分页')
    const unbound = audit.unbound_config_keys[0]
    assert.equal(unbound.confidence, 'medium', '未绑定键应是 medium 置信候选')
    assert.equal(unbound.reason, 'no_static_binding_consumer', '未绑定键原因应为 no_static_binding_consumer')
    assert.equal(typeof unbound.confidence_reason, 'string', '未绑定键应带 confidence_reason')
    assert.ok(Array.isArray(unbound.verify_commands) && unbound.verify_commands.length > 0, '未绑定键应带 verify_commands')
    assert.ok(audit.unbound_config_keys.some((item) => item.normalized_key === 'server.port' || item.key === 'server.port' || String(item.key).endsWith('server.port')), `应发现 fixture 的 server.port：${clip(JSON.stringify(audit.unbound_config_keys.map((item) => item.key)))}`)

    // 2.8.0/2.9.0：依赖/配置查询与列表分页修复（工具数/字段/索引格式不变；契约仍为 2.7.0 的 34 工具 / 26 整形 / 格式 4）。
    // fixture 的 pom.xml 有 2 个直接依赖（其余为 dependencyManagement/exclusions/profiles/插件依赖）；
    // build.gradle 有 5 个依赖（命名参数 1、runtimeOnly 1、compileOnly 1、testImplementation 1、点号属性版本 1）。
    // ivy.xml 有 5 个 Ant/Ivy 静态依赖（type=IVY；conf→scope 启发式；1 个缺 org 回退 info.organisation、revConstraint 版本别名、classifier）。
    const depsAll = await callTool(client, 'find_dependencies', { query: '*' }, REQUEST_TIMEOUT_MS, true)
    const depNames = depsAll.dependencies.map((dep) => dep.artifact_id)
    assert.equal(depsAll.total, 12, `2.8.0/2.9.0 find_dependencies total 应为真实 COUNT(*)=12：${clip(JSON.stringify(depsAll))}`)
    assert.equal(depsAll.returned, 12, `2.8.0/2.9.0 find_dependencies returned=${depsAll.returned}`)
    assert.equal(depsAll.has_more, false, 'find_dependencies 一次取完时 has_more 应为 false')
    assert.ok(depNames.includes('direct-runtime') && depNames.includes('junit-jupiter'), `Maven 直接依赖应返回：${clip(JSON.stringify(depNames))}`)
    for (const excluded of ['excluded-transitive', 'managed-bom-dep', 'profile-only-dep', 'plugin-inner-dep', 'demo-maven-plugin']) {
      assert.ok(!depNames.includes(excluded), `2.8.0 Maven 结果不应包含非自身直接依赖 ${excluded}：${clip(JSON.stringify(depNames))}`)
    }
    const depByArtifact = new Map(depsAll.dependencies.map((dep) => [dep.artifact_id, dep]))
    assert.equal(depByArtifact.get('direct-runtime')?.scope, 'compile', 'Maven 默认 scope 应为 compile')
    assert.equal(depByArtifact.get('junit-jupiter')?.scope, 'test', 'Maven test scope 应保留')
    assert.equal(depByArtifact.get('named-args')?.group_id, 'com.example.gradle', 'Gradle 旧式命名参数应解析出 group')
    assert.equal(depByArtifact.get('named-args')?.version, '1.2.3', 'Gradle 旧式命名参数应解析出 version')
    assert.equal(depByArtifact.get('named-args')?.scope, 'compile', 'implementation 应映射为 compile')
    assert.equal(depByArtifact.get('runtime-only')?.scope, 'runtime', '2.8.0 runtimeOnly 应映射为 runtime')
    assert.equal(depByArtifact.get('compile-only')?.scope, 'provided', '2.8.0 compileOnly 应映射为 provided')
    assert.equal(depByArtifact.get('test-only')?.scope, 'test', '2.8.0 testImplementation 应映射为 test')
    assert.equal(depByArtifact.get('property-version')?.version, '2.10.1', '2.8.0 应解析 gradle.properties 点号变量 ${gson.version}')
    assert.equal(depByArtifact.get('property-version')?.scope, 'compile', 'implementation 带属性版本应映射为 compile')
    // 2.9.0：ivy.xml 静态解析出的 5 个 IVY 依赖。
    assert.equal(depsAll.dependencies.filter((dep) => dep.type === 'IVY').length, 5, `2.9.0 应有 5 个 type=IVY 依赖：${clip(JSON.stringify(depsAll.dependencies.map((dep) => [dep.artifact_id, dep.type])))}`)
    for (const [artifact, scope, version, line] of [
      ['ivy-compile', 'compile', '1.0.0', 5],
      ['ivy-test', 'test', '2.0.0', 6],
      ['ivy-runtime', 'runtime', '3.0.0', 7],
      ['ivy-provided', 'provided', '4.0.0', 8],
    ]) {
      const ivyDep = depByArtifact.get(artifact)
      assert.equal(ivyDep?.type, 'IVY', `2.9.0 ${artifact} 的 type 应为 IVY：${clip(JSON.stringify(ivyDep))}`)
      assert.equal(ivyDep?.group_id, 'org.example.ivy', `2.9.0 ${artifact} 的 org 应映射为 group_id`)
      assert.equal(ivyDep?.scope, scope, `2.9.0 ${artifact} conf 应启发式映射为 ${scope}`)
      assert.equal(ivyDep?.version, version, `2.9.0 ${artifact} 的 rev 应映射为 version`)
      assert.equal(ivyDep?.file, 'ivy.xml', `2.9.0 ${artifact} 应来自 ivy.xml`)
      assert.equal(ivyDep?.line, line, `2.9.0 ${artifact} 的行号应为 ${line}`)
    }
    const ivyDefaultOrg = depByArtifact.get('ivy-default-org')
    assert.equal(ivyDefaultOrg?.group_id, 'com.example.ivy', '2.9.0 缺 org 的 Ivy 依赖应回退到 info.organisation')
    assert.equal(ivyDefaultOrg?.version, '5.0.0', '2.9.0 revConstraint 应作为 rev 的别名')
    assert.equal(ivyDefaultOrg?.scope, 'compile', '2.9.0 无 conf 的 Ivy 依赖应默认 compile')
    assert.equal(ivyDefaultOrg?.classifier, 'tests', '2.9.0 Ivy classifier 应保留')
    assert.equal(typeof depsAll.notice, 'string', `2.9.0 根存在 ivy.xml 时 find_dependencies 应附 notice：${clip(JSON.stringify(depsAll.notice))}`)
    assert.ok(depsAll.notice.includes('ivy.xml') && depsAll.notice.includes('静态启发式') && depsAll.notice.includes('不执行 Ant'), `2.9.0 notice 应说明 Ant 静态解析限制：${clip(depsAll.notice)}`)
    const pomDeps = await callTool(client, 'find_dependencies', { dep_type: 'POM' }, REQUEST_TIMEOUT_MS, true)
    assert.equal(pomDeps.total, 2, `2.8.0 dep_type:POM total=${pomDeps.total}`)
    const gradleDeps = await callTool(client, 'find_dependencies', { dep_type: 'GRADLE' }, REQUEST_TIMEOUT_MS, true)
    assert.equal(gradleDeps.total, 5, `2.8.0 dep_type:GRADLE total=${gradleDeps.total}`)
    const ivyDeps = await callTool(client, 'find_dependencies', { dep_type: 'IVY' }, REQUEST_TIMEOUT_MS, true)
    assert.equal(ivyDeps.total, 5, `2.9.0 dep_type:IVY total=${ivyDeps.total}`)
    assert.equal(ivyDeps.returned, 5, `2.9.0 dep_type:IVY returned=${ivyDeps.returned}`)
    assert.ok(ivyDeps.dependencies.every((dep) => dep.type === 'IVY'), '2.9.0 dep_type:IVY 应只返回 IVY 依赖')
    const depsZero = await callTool(client, 'find_dependencies', { query: 'no-such-dependency', dep_type: 'GRADLE' }, REQUEST_TIMEOUT_MS, true)
    assert.equal(depsZero.total, 0, `2.9.0 无匹配依赖时 total 应为 0：${clip(JSON.stringify(depsZero))}`)
    assert.ok(String(depsZero.notice ?? '').includes('当前未解析到匹配依赖'), `2.9.0 total=0 且有 Ant 清单时 notice 应提示未解析到匹配依赖：${clip(JSON.stringify(depsZero.notice))}`)
    const depsPage = await callTool(client, 'find_dependencies', { query: '*', limit: 2 }, REQUEST_TIMEOUT_MS, true)
    assert.equal(depsPage.total, 12, '2.8.0/2.9.0 find_dependencies 分页时 total 仍应为真实总数 12')
    assert.equal(depsPage.returned, 2)
    assert.equal(depsPage.offset, 0)
    assert.equal(depsPage.limit, 2)
    assert.equal(depsPage.has_more, true)
    assert.equal(depsPage.next_offset, 2, '2.8.0 find_dependencies 应给出 next_offset')
    assert.equal(depsPage.dependencies.length, 2, 'find_dependencies 当前页只应返回 limit 条')
    const depsPage2 = await callTool(client, 'find_dependencies', { query: '*', limit: 2, offset: depsPage.next_offset }, REQUEST_TIMEOUT_MS, true)
    assert.equal(depsPage2.offset, 2)
    assert.equal(depsPage2.returned, 2)
    assert.notEqual(depsPage2.dependencies[0].artifact_id, depsPage.dependencies[0].artifact_id, 'find_dependencies 用 next_offset 应取到后续条目')
    for (const literal of ['%', '_', '\\']) {
      const hit = await callTool(client, 'find_dependencies', { query: literal }, REQUEST_TIMEOUT_MS, true)
      assert.equal(hit.total, 0, `2.8.0 find_dependencies query=${JSON.stringify(literal)} 应按字面量匹配（fixture 不含该字符，应为 0 命中）：${clip(JSON.stringify(hit.dependencies?.map((dep) => dep.artifact_id)))}`)
    }
    // search_config：query=server 命中 application.yml 的 2 个配置条目（同文件任一命中 → 该文件所有条目都出现，content 是整份原文）。
    const configFirst = await callTool(client, 'search_config', { query: 'server', limit: 1 }, REQUEST_TIMEOUT_MS, true)
    assert.equal(configFirst.total, 2, `2.8.0 search_config total 应为真实 COUNT(*)=2：${clip(JSON.stringify({ total: configFirst.total, entries: configFirst.config_entries }))}`)
    assert.equal(configFirst.returned, 1)
    assert.equal(configFirst.has_more, true)
    assert.equal(configFirst.next_offset, 1, '2.8.0 search_config 应给出 next_offset')
    assert.equal(configFirst.config_entries.length, 1, 'search_config 当前页只应返回 limit 条')
    const configEntry = configFirst.config_entries[0]
    assert.equal(typeof configEntry.content, 'string', 'search_config content 应为整份文件原文')
    assert.ok(configEntry.content.includes('server:') && configEntry.content.includes('port: 8080'), 'content 应包含命中的 server.port 原文')
    assert.ok(configEntry.content.includes('app:') && configEntry.content.includes('greeting: hello'), 'content 应是整份文件原文（含同文件未命中的 app.greeting）')
    const configSecond = await callTool(client, 'search_config', { query: 'server', limit: 1, offset: configFirst.next_offset }, REQUEST_TIMEOUT_MS, true)
    assert.equal(configSecond.offset, 1)
    assert.equal(configSecond.returned, 1)
    assert.equal(configSecond.has_more, false, 'search_config 第二页应已到末页')
    assert.ok(configSecond.next_offset == null, 'search_config 末页 next_offset 应为 null 或被省略')
    assert.notEqual(configSecond.config_entries[0].key, configEntry.key, 'search_config 第二页应返回同一文件里的另一个配置键')
    // 2.9.0：YAML 精确叶子行号（同名 name 不再串行）。
    const yamlExtra = await callTool(client, 'search_config', { query: 'alpha' }, REQUEST_TIMEOUT_MS, true)
    assert.equal(yamlExtra.total, 3, `2.9.0 search_config query=alpha 应命中 extra.yml 全部 3 个条目：${clip(JSON.stringify({ total: yamlExtra.total, keys: yamlExtra.config_entries?.map((entry) => [entry.key, entry.line]) }))}`)
    const yamlEntries = new Map(yamlExtra.config_entries.map((entry) => [entry.key, entry]))
    assert.equal(yamlEntries.get('first.name')?.value, 'alpha', '2.9.0 first.name 值应为 alpha')
    assert.equal(yamlEntries.get('second.name')?.value, 'beta', '2.9.0 second.name 值应为 beta')
    assert.equal(yamlEntries.get('first.name')?.line, 2, `2.9.0 first.name 行号应为 2：${yamlEntries.get('first.name')?.line}`)
    assert.equal(yamlEntries.get('second.name')?.line, 4, `2.9.0 second.name 行号应为 4：${yamlEntries.get('second.name')?.line}`)
    assert.equal(yamlEntries.get('third')?.line, 5, `2.9.0 third 行号应为 5：${yamlEntries.get('third')?.line}`)
    // 2.9.0：.properties BOM/续行/转义/分隔符修复（query=world 命中整个文件原文，因此返回该文件全部 4 个条目）。
    const props = await callTool(client, 'search_config', { query: 'world' }, REQUEST_TIMEOUT_MS, true)
    assert.equal(props.total, 4, `2.9.0 search_config query=world 应命中 application-demo.properties 全部 4 个条目：${clip(JSON.stringify({ total: props.total, entries: props.config_entries?.map((entry) => [entry.key, entry.value, entry.line]) }))}`)
    const propEntries = new Map(props.config_entries.map((entry) => [entry.key, entry]))
    assert.equal(propEntries.get('first')?.value, 'hello world', `2.9.0 .properties 反斜杠续行应拼接为 "hello world"：${JSON.stringify(propEntries.get('first')?.value)}`)
    assert.equal(propEntries.get('first')?.line, 2, '2.9.0 续行条目行号应取逻辑行起始行 2')
    assert.equal(propEntries.get('second')?.value, '42', '2.9.0 .properties ":" 分隔应生效')
    assert.equal(propEntries.get('second')?.line, 4, '2.9.0 second 行号应为 4')
    assert.equal(propEntries.get('third')?.value, 'spaced', '2.9.0 .properties 空白分隔应生效')
    assert.equal(propEntries.get('third')?.line, 5, '2.9.0 third 行号应为 5')
    assert.equal(propEntries.get('unicode')?.value, '\u4f60\u597d', `2.9.0 .properties \\uXXXX 转义应解为 你好：${JSON.stringify(propEntries.get('unicode')?.value)}`)
    assert.equal(propEntries.get('unicode')?.line, 6, '2.9.0 unicode 行号应为 6')
    // 2.9.0：.env 小写 export 前缀、未加引号值中保留 URL fragment/#RRGGBB、引号内 # 保留、空值为 ""。
    const env = await callTool(client, 'search_config', { query: 'example.test' }, REQUEST_TIMEOUT_MS, true)
    assert.equal(env.total, 4, `2.9.0 search_config query=example.test 应命中 demo.env 全部 4 个条目：${clip(JSON.stringify({ total: env.total, entries: env.config_entries?.map((entry) => [entry.key, entry.value]) }))}`)
    const envEntries = new Map(env.config_entries.map((entry) => [entry.key, entry]))
    assert.equal(envEntries.get('DEMOURI')?.value, 'https://example.test/#frag', `2.9.0 .env 应剥离 export 前缀并保留未加引号值内的 #frag：${JSON.stringify(envEntries.get('DEMOURI')?.value)}`)
    assert.equal(envEntries.get('DEMOCOLOR')?.value, '#fff', '2.9.0 .env 未加引号值 #fff 应保留')
    assert.equal(envEntries.get('QUOTEDHASH')?.value, '#fff', '2.9.0 .env 引号内 # 应保留、引号后空白起始的 # 注释应剥离')
    assert.equal(envEntries.get('DEMOEMPTY')?.value, '', '2.9.0 .env 空值应得到 ""')
    for (const literal of ['%', '_']) {
      const hit = await callTool(client, 'search_config', { query: literal }, REQUEST_TIMEOUT_MS, true)
      assert.equal(hit.total, 0, `2.8.0 search_config query=${JSON.stringify(literal)} 应按字面量匹配（fixture 不含该字符，应为 0 命中）：${clip(JSON.stringify(hit.config_entries?.map((entry) => entry.key)))}`)
    }
    // query="\\" 只匹配含字面反斜杠的 application-demo.properties 原文（续行/转义文本），不再把反斜杠当 LIKE 转义前缀。
    const backslashHit = await callTool(client, 'search_config', { query: '\\' }, REQUEST_TIMEOUT_MS, true)
    assert.equal(backslashHit.total, 4, `2.9.0 search_config query=反斜杠 应字面命中 properties 原文的 4 个条目：${clip(JSON.stringify({ total: backslashHit.total, keys: backslashHit.config_entries?.map((entry) => entry.key) }))}`)
    assert.deepEqual(backslashHit.config_entries.map((entry) => entry.key).sort(), ['first', 'second', 'third', 'unicode'], '2.9.0 反斜杠字面量只应命中 application-demo.properties 的条目')
    // 2.8.0：非法参数返回 JSON-RPC 顶层 error；核心 3.9.1 起 IllegalArgumentException 映射为 -32602 Invalid params（message 含可读的参数错误），不再是 result.isError 或 -32603。
    const rpcErrorCases = [
      ['find_dependencies', { query: '*', dep_type: 'NPM' }, /dep_type 必须是 POM、GRADLE 或 IVY/],
      ['find_dependencies', { query: '*', limit: 0 }, /参数无效: limit/],
      ['search_config', { query: 'server', limit: 0 }, /参数无效: limit/],
    ]
    for (const [name, args, pattern] of rpcErrorCases) {
      await assert.rejects(
        () => client.request('tools/call', { name, arguments: args }),
        (error) => {
          const message = String(error?.message ?? '')
          return /JSON-RPC 错误 -32602/.test(message) && /Invalid params:/.test(message) && !/-32603|Tool execution failed:/.test(message) && pattern.test(message)
        },
        `2.8.0 非法参数应返回 JSON-RPC 顶层 error（可读 error.message）：${name} ${JSON.stringify(args)}`,
      )
    }
    console.log(`✓ 2.8.0/2.9.0 依赖/配置/错误语义通过：find_dependencies total=${depsAll.total}（POM ${pomDeps.total} + GRADLE ${gradleDeps.total} + IVY ${ivyDeps.total}，命名参数 named-args@${depByArtifact.get('named-args').version}，属性版本 property-version@${depByArtifact.get('property-version').version}，runtimeOnly→${depByArtifact.get('runtime-only').scope} / compileOnly→${depByArtifact.get('compile-only').scope} / testImplementation→${depByArtifact.get('test-only').scope}，IVY conf→scope：compile→${depByArtifact.get('ivy-compile').scope} / test→${depByArtifact.get('ivy-test').scope} / runtime→${depByArtifact.get('ivy-runtime').scope} / provided→${depByArtifact.get('ivy-provided').scope}，缺 org 回退 ${depByArtifact.get('ivy-default-org').group_id}@${depByArtifact.get('ivy-default-org').version}，notice 说明 Ant 静态解析限制），分页 limit=2 → total=${depsPage.total}、next_offset=${depsPage.next_offset}；search_config query=server total=${configFirst.total}，两页 returned=${configFirst.returned}+${configSecond.returned}，next_offset=${configFirst.next_offset}，content=整份原文；2.9.0 YAML 同名叶子行号 first.name=${yamlEntries.get('first.name').line}/second.name=${yamlEntries.get('second.name').line}，.properties 续行="${propEntries.get('first').value}"(line ${propEntries.get('first').line})、\\uXXXX→${propEntries.get('unicode').value}，.env export/#片段/引号内 #/空值解析正确；非法 dep_type 与 limit 均返回顶层 JSON-RPC error 且 message 可读`)

    // 2.7.0/3.9.1 工作区变更端到端：修改已跟踪文件后，若 watcher 尚未完成增量，index_status/health 报 stale + worktree_changed（索引摘要与当前摘要不同）；
    // 若 watcher 已完成增量（snapshot_kind=watcher_incremental），核心 3.9.1 会同步 dirty digest 与提交元数据，此时必须报 fresh、摘要一致且提交可核对。两种状态都必须自洽。
    writeFileSync(join(demoDir, calculatorRel), calculatorSource.replace('return a + b;', 'return a + b + 1;'), 'utf8')
    let dirtyStatus = null
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 700))
      dirtyStatus = await callTool(client, 'index_status', {}, REQUEST_TIMEOUT_MS, true)
      if ((dirtyStatus.state === 'stale' && dirtyStatus.detection === 'worktree_changed') || (dirtyStatus.state === 'fresh' && dirtyStatus.snapshot_kind === 'watcher_incremental')) break
    }
    const dirtyHealth = await callTool(client, 'health')
    const dirtyHealthStats = Array.isArray(dirtyHealth.project_stats) ? dirtyHealth.project_stats[0] : null
    if (dirtyStatus?.state === 'stale') {
      assert.equal(dirtyStatus.detection, 'worktree_changed', `未提交的工作区修改应被识别为 worktree_changed：detection=${dirtyStatus?.detection}`)
      assert.equal(typeof dirtyStatus.index_worktree_digest, 'string', 'stale 时应返回建索引时的脏文件摘要')
      assert.equal(typeof dirtyStatus.current_worktree_digest, 'string', 'stale 时应返回当前脏文件摘要')
      assert.notEqual(dirtyStatus.index_worktree_digest, dirtyStatus.current_worktree_digest, '工作区变更后建索引摘要与当前摘要应不同')
      assert.ok(Number(dirtyStatus.current_worktree_dirty_files) >= 1, `current_worktree_dirty_files=${dirtyStatus.current_worktree_dirty_files}`)
      assert.ok(dirtyStatus.index_commit_line.includes('索引状态 stale'), `stale 时 index_commit_line 应带过期提示：${dirtyStatus.index_commit_line}`)
      assert.equal(dirtyHealthStats?.state, 'stale', `工作区变更后 health.project_stats[].state 应为 stale：${dirtyHealthStats?.state}`)
      assert.equal(dirtyHealthStats?.detection, 'worktree_changed', `工作区变更后 health.project_stats[].detection 应为 worktree_changed：${dirtyHealthStats?.detection}`)
      assert.ok(Number(dirtyHealth.stale_projects) >= 1, `工作区变更后 health.stale_projects 应 >= 1：${dirtyHealth.stale_projects}`)
      assert.equal(Number(dirtyHealth.ready_projects), 0, `工作区变更后 health.ready_projects 应为 0：${dirtyHealth.ready_projects}`)
      assert.equal(typeof dirtyHealthStats?.index_commit_line, 'string', 'health.project_stats[] 应带 index_commit_line')
      assert.ok(dirtyHealthStats.index_commit_line.includes('索引状态 stale'), `health index_commit_line 应带过期提示：${dirtyHealthStats.index_commit_line}`)
    } else {
      assert.equal(dirtyStatus?.state, 'fresh', `修改文件后 index_status.state 应为 stale（watcher 未追上，detection=worktree_changed）或 fresh（watcher 增量已同步，snapshot_kind=watcher_incremental）：${clip(JSON.stringify(dirtyStatus))}`)
      assert.equal(dirtyStatus?.snapshot_kind, 'watcher_incremental', `watcher 增量后应标记 snapshot_kind=watcher_incremental：${dirtyStatus?.snapshot_kind}`)
      assert.equal(dirtyStatus?.commit_verified, true, `watcher 增量保留 last_indexed_commit 且 HEAD 未变，commit_verified 应为 true：${clip(JSON.stringify(dirtyStatus))}`)
      assert.equal(typeof dirtyStatus.index_worktree_digest, 'string', 'fresh 时应返回建索引时的脏文件摘要')
      assert.equal(dirtyStatus.index_worktree_digest, dirtyStatus.current_worktree_digest, 'watcher 增量同步后建索引摘要与当前摘要应一致')
      assert.equal(Number(dirtyStatus.changed_files), 0, `watcher 增量同步后 changed_files 应为 0：${dirtyStatus?.changed_files}`)
      assert.equal(dirtyHealthStats?.state, 'fresh', `watcher 增量同步后 health.project_stats[].state 应为 fresh：${dirtyHealthStats?.state}`)
      assert.ok(Number(dirtyHealth.ready_projects) >= 1, `watcher 增量同步后 health.ready_projects 应 >= 1：${dirtyHealth.ready_projects}`)
    }
    // 恢复 fixture 并重建 → 工作区摘要重新一致，恢复 fresh。
    writeFileSync(join(demoDir, calculatorRel), calculatorSource, 'utf8')
    const reindexedAfterDirty = await reindexWithRetry(client, {})
    assert.equal(reindexedAfterDirty.status, 'succeeded', `恢复后重建应成功：${clip(JSON.stringify(reindexedAfterDirty))}`)
    const recovered = await callTool(client, 'index_status', {}, REQUEST_TIMEOUT_MS, true)
    assert.equal(recovered.state, 'fresh', `恢复并重建后 index_status.state 应为 fresh：${clip(JSON.stringify(recovered))}`)
    assert.equal(recovered.index_worktree_digest, recovered.current_worktree_digest, '重建后建索引摘要与当前摘要应重新一致')
  console.log(`✓ 2.7.0 工作区观测通过：clean snapshot=${status.index_worktree_digest}；修改后 ${dirtyStatus.state === 'stale' ? `stale/worktree_changed，indexed=${dirtyStatus.index_worktree_digest} vs current=${dirtyStatus.current_worktree_digest}（脏文件 ${dirtyStatus.current_worktree_dirty_files} 个），health stale_projects=${dirtyHealth.stale_projects}/ready_projects=${dirtyHealth.ready_projects}` : `watcher 增量已同步（snapshot_kind=${dirtyStatus.snapshot_kind}, commit_verified=${dirtyStatus.commit_verified}, digest=${dirtyStatus.index_worktree_digest}），health ready_projects=${dirtyHealth.ready_projects}`}；重建后恢复 fresh`)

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
  // 本节沿用 full 档的 34 工具契约；显式选择 full 覆盖插件的 core 默认值。
      toolProfile: 'full',
    },
    { cwd: tempRoot, env: { ...process.env, DSH_HOME: homeDir }, homeDir },
  )
  assert.equal(plan.mode, 'multi')
  assert.equal(plan.env.JINDEX_TOOL_PROFILE, 'full', `多项目 full 档启动 env 应注入 JINDEX_TOOL_PROFILE=full：${JSON.stringify(plan.env)}`)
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
    const auditTool = list.tools.find((tool) => tool.name === 'audit_config_tree')
    assert.ok(auditTool?.inputSchema?.properties?.project, '多项目模式下 audit_config_tree 应带 project 参数')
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
    // 2.7.0：多项目状态条目同样带 index_commit_line（这两个 fixture 不是 git 仓库，工作区摘要为空会被核心省略，不断言键存在）。
    const alphaStatus = await callTool(client, 'index_status', { project: 'alpha' }, REQUEST_TIMEOUT_MS, true)
    assert.equal(alphaStatus.state, 'fresh', `alpha.index_status.state=${alphaStatus.state}`)
    assert.equal(typeof alphaStatus.index_commit_line, 'string', '多项目 index_status 应含 index_commit_line')
    assert.ok(alphaStatus.index_commit_line.includes('索引对应提交'), `多项目 index_commit_line 文案不符：${alphaStatus.index_commit_line}`)
    assert.ok(!alphaStatus.index_commit_line.includes('索引状态 stale'), `fresh 项目不应提示 stale：${alphaStatus.index_commit_line}`)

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

async function runCoreProfile(tempRoot, homeDir, javaPath) {
  // 插件默认路径：不传 toolProfile/toolLoading → core + eager，并向核心注入 JINDEX_TOOL_PROFILE=core。
  // 使用独立夹具，验证从空索引经 jcode_index facade 重建后的 brief 信封、游标翻页、verbose 与错误形态。
  const dir = join(tempRoot, 'core-demo')
  writeFixture(dir, 'src/main/java/com/example/core/UserService.java', [
    'package com.example.core;',
    '',
    'public class UserService {',
    '    private final UserRepo repo;',
    '    public UserService(UserRepo repo) { this.repo = repo; }',
    '    public String load(long id) { return repo.find(id); }',
    '    public String other(long id) { return repo.find(id + 1); }',
    '    public String unused() { return "x"; }',
    '}',
    '',
  ].join('\n'))
  writeFixture(dir, 'src/main/java/com/example/core/UserRepo.java', [
    'package com.example.core;',
    '',
    'public class UserRepo {',
    '    public String find(long id) { return "u" + id; }',
    '}',
    '',
  ].join('\n'))
  writeFixture(dir, 'src/main/resources/application.yml', [
    'server:',
    '  port: 8080',
    'app:',
    '  greeting: hello',
    '  cache:',
    '    redis:',
    '      enabled: true',
    '      timeout-ms: 30000',
    '      max-connections: 16',
    '      retry-count: 3',
    '      pool-size: 8',
    '',
  ].join('\n'))
  // 3.6.1 smoke fixture：真实的配置绑定/路由注解，覆盖证据元数据、审计原因分档与否定结论。
  writeFixture(dir, 'src/main/java/com/example/core/CacheProperties.java', [
    'package com.example.core;',
    '',
    'import org.springframework.boot.context.properties.ConfigurationProperties;',
    '',
    '@ConfigurationProperties(prefix = "app.cache")',
    'public class CacheProperties {',
    '    private Redis redis;',
    '    public Redis getRedis() { return redis; }',
    '    public void setRedis(Redis redis) { this.redis = redis; }',
    '    public static class Redis {',
    '        private boolean enabled;',
    '        public boolean isEnabled() { return enabled; }',
    '        public void setEnabled(boolean enabled) { this.enabled = enabled; }',
    '    }',
    '}',
    '',
  ].join('\n'))
  writeFixture(dir, 'src/main/java/com/example/core/TagsHeaderController.java', [
    'package com.example.core;',
    '',
    'import org.springframework.web.bind.annotation.GetMapping;',
    'import org.springframework.web.bind.annotation.PutMapping;',
    'import org.springframework.web.bind.annotation.RestController;',
    '',
    '@RestController',
    'public class TagsHeaderController {',
    '    @GetMapping("/core-demo/tags-header")',
    '    public String readTagsHeader() {',
    '        return "get";',
    '    }',
    '',
    '    @PutMapping("/core-demo/tags-header")',
    '    public String writeTagsHeader(String body) {',
    '        return body;',
    '    }',
    '}',
    '',
  ].join('\n'))
  const plan = resolveLaunchPlan(
    { projectRoot: dir, jarPath: BUNDLED_JAR, javaPath },
    { cwd: tempRoot, env: { ...process.env, DSH_HOME: homeDir }, homeDir },
  )
  assert.equal(plan.mode, 'single')
  assert.equal(plan.env.JINDEX_TOOL_PROFILE, 'core', `默认启动 env 应注入 JINDEX_TOOL_PROFILE=core：${JSON.stringify(plan.env)}`)
  console.log(`✓ core 档启动计划（未显式配置档位）：JINDEX_TOOL_PROFILE=${plan.env.JINDEX_TOOL_PROFILE}，工具加载默认 eager`)

  const client = startClient(plan, 'core')
  try {
    await initialize(client, 'core')

    const list = await client.request('tools/list', {})
    assert.ok(Array.isArray(list?.tools), 'tools/list 应返回 tools 数组')
    const names = list.tools.map((tool) => tool.name)
    assert.deepEqual([...names].sort(), [...CORE_FACADE_TOOLS].sort(), `core 档 tools/list 应恰为 6 个 facade：${JSON.stringify(names)}`)
    assert.equal(names.length, 6, `core 档 tools/list 应为 6 个工具：实际 ${names.length}`)
    assert.equal(names.includes('load_tools'), false, 'core 档 eager 加载：工具列表不应要求 load_tools 步骤')
    assert.equal(names.includes('find_symbol'), false, 'core 档不应暴露底层工具 find_symbol')
    const indexSchema = list.tools.find((tool) => tool.name === 'jcode_index')?.inputSchema?.properties ?? {}
    assert.ok('mode' in indexSchema && 'job_id' in indexSchema, 'jcode_index schema 应包含 mode/job_id')
    const impactSchema = list.tools.find((tool) => tool.name === 'jcode_impact')?.inputSchema?.properties ?? {}
    assert.ok('cursor' in impactSchema && 'limit' in impactSchema && 'verbose' in impactSchema && 'summary_only' in impactSchema, 'jcode_impact schema 应包含 cursor/limit/verbose/summary_only')
    console.log(`✓ core 档 tools/list 返回 ${names.length} 个工具（${names.join('、')}），无需 load_tools`)

    const empty = await callTool(client, 'jcode_index', {})
    for (const key of ['answer', 'evidence', 'next', 'index', 'truncated', 'report']) {
      assert.ok(key in empty, `jcode_index brief 缺少信封字段 ${key}：${clip(JSON.stringify(empty))}`)
    }
    assert.equal(typeof empty.answer, 'string', 'brief.answer 应为可读字符串')
    assert.ok(empty.answer.includes('empty'), `空索引 brief.answer 应说明状态：${clip(empty.answer)}`)
    assert.ok(Array.isArray(empty.evidence) && empty.evidence.length === 0, '空索引 brief.evidence 应为空数组')
    assert.equal(empty.next, null, '空索引 brief.next 应为 null')
    assert.equal(empty.truncated, false, '空索引 brief.truncated 应为 false')
    assert.equal(empty.index.state, 'empty', `空索引 brief.index.state 应为 empty：${empty.index?.state}`)
    assert.equal(empty.report.state, 'empty', `空索引 brief.report.state 应为 empty：${empty.report?.state}`)

    const started = await callTool(client, 'jcode_index', { mode: 'reindex' })
    assert.ok(started.answer.includes('已提交后台重建任务'), `reindex brief.answer 应说明已提交任务：${clip(started.answer)}`)
    assert.equal(started.index.refreshing, true, 'reindex brief.index.refreshing 应为 true')
    assert.equal(started.next, null, 'reindex brief.next 应为 null')
    assert.equal(started.truncated, false, 'reindex brief.truncated 应为 false')
    assert.ok(Array.isArray(started.evidence) && started.evidence.length === 0, 'reindex brief.evidence 应为空数组')
    const jobId = started.report?.job_id ?? started.report?.job?.job_id
    assert.ok(typeof jobId === 'string' && jobId.length > 0, `jcode_index reindex 应在 report 返回 job_id：${clip(JSON.stringify(started.report))}`)
    let job = null
    const deadline = Date.now() + 120_000
    while (Date.now() < deadline) {
      await new Promise((resolveWait) => setTimeout(resolveWait, 300))
      const status = await callTool(client, 'jcode_index', { mode: 'status', job_id: jobId }, REQUEST_TIMEOUT_MS, true)
      job = status.report?.job ?? null
      if (job && (job.status === 'succeeded' || job.status === 'failed')) break
    }
    assert.ok(job, `通过 jcode_index status(job_id=${jobId}) 应看到任务进度：${clip(JSON.stringify(job))}`)
    assert.equal(job.status, 'succeeded', `core 档重建任务应成功：${clip(JSON.stringify(job))}`)
    assert.equal(job.project, 'core-demo', `job.project 应为 core-demo：${job.project}`)
    const ready = await callTool(client, 'jcode_index', {}, REQUEST_TIMEOUT_MS, true)
    assert.equal(ready.index.state, 'fresh', `重建后 brief.index.state 应为 fresh：${ready.index?.state}`)
    assert.equal(ready.report.state, 'fresh', `重建后 brief.report.state 应为 fresh：${ready.report?.state}`)
    assert.equal(String(ready.report.index_format_version), '5', `索引格式应为 5：${ready.report.index_format_version}`)
    assert.equal(ready.report.ast_usage_complete, true, `重建后 AST 证据应完整：${ready.report.ast_usage_complete}`)
    assert.ok(Number(ready.report.symbols) > 0, `重建后 symbols 应 > 0：${ready.report.symbols}`)
    console.log(`✓ core 档 jcode_index 通过：空索引 → reindex 任务 ${clip(jobId, 12)} succeeded → fresh/format 5/AST 完整；brief.answer=${clip(ready.answer, 72)}`)

    // jcode_impact：2 条引用，limit:1 时 next.cursor 原样回传取下一页；末页 next=null 且 answer 不再提示继续。
    const page1 = await callTool(client, 'jcode_impact', { name: 'find', limit: 1 })
    assert.equal(page1.report?.total, 2, `jcode_impact report.total 应为 2：${clip(JSON.stringify(page1.report))}`)
    assert.ok(Array.isArray(page1.evidence) && page1.evidence.length === 1, `jcode_impact 首页 evidence 应恰好 1 条：${clip(JSON.stringify(page1.evidence))}`)
    assert.ok(page1.next && typeof page1.next.cursor === 'string' && page1.next.cursor.length > 0, '首页还有结果时应返回 next.cursor')
    assert.equal(page1.truncated, true, '首页 truncated 应为 true')
    assert.equal(page1.report?.pagination?.has_more, true, '首页 report.pagination.has_more 应为 true')
    assert.ok(page1.answer.includes('找到 2 条引用') && page1.answer.includes('next.cursor'), `首页 answer 应提示 next.cursor：${clip(page1.answer)}`)
    const page2 = await callTool(client, 'jcode_impact', { name: 'find', limit: 1, cursor: page1.next.cursor })
    assert.equal(page2.report?.total, 2, `第二页 report.total 仍应为真实总数 2：${clip(JSON.stringify(page2.report))}`)
    assert.ok(Array.isArray(page2.evidence) && page2.evidence.length === 1, '第二页 evidence 应恰好 1 条')
    assert.notEqual(page2.evidence[0].line, page1.evidence[0].line, '第二页应返回与第一页不同的证据位置')
    assert.equal(page2.next, null, '末页 next 应为 null')
    assert.equal(page2.truncated, false, '末页 truncated 应为 false')
    assert.equal(page2.answer, '找到 2 条引用。', `末页 answer 不应再提示“用 next.cursor 继续”：${clip(page2.answer)}`)
    assert.equal(page2.answer.includes('继续'), false, `末页 answer 不应包含继续翻页提示：${clip(page2.answer)}`)
    assert.equal(page2.report?.pagination?.has_more, false, '末页 report.pagination.has_more 应为 false')
    console.log(`✓ core 档 jcode_impact 游标翻页通过：next.cursor ${clip(page1.next.cursor, 18)}… 取回第二页（line ${page1.evidence[0].line}→${page2.evidence[0].line}）；末页 next=null，answer="${page2.answer}"`)

    // ── brief 契约：默认 brief 5 条 / 12 KB、summary_only 仅 counts/verify、新鲜度与证据安全标记 ──
    assert.equal(page1.index?.fresh, true, `新鲜索引的 index.fresh 应为 true：${clip(JSON.stringify(page1.index))}`)
    assert.equal(page1.index?.negative_claim_safe, true, `新鲜且 AST 完整的索引 negative_claim_safe 应为 true：${clip(JSON.stringify(page1.index))}`)
    assert.ok(Array.isArray(page1.verify) && page1.verify.every((line) => typeof line === 'string' && line.trim().length > 0), `brief 应携带可读的 verify[]：${clip(JSON.stringify(page1.verify))}`)
    const defaultBrief = await callTool(client, 'jcode_impact', { name: 'find' })
    assert.equal(defaultBrief.report?.total, 2, `默认 brief total 应为 2：${clip(JSON.stringify(defaultBrief.report))}`)
    assert.equal(defaultBrief.evidence?.length, 2, `默认 brief（无 limit）应一次返回 2 条证据：${clip(JSON.stringify(defaultBrief.evidence))}`)
    assert.equal(defaultBrief.truncated, false, '默认 brief 返回全部 2 条证据时 truncated 应为 false')
    assert.equal(defaultBrief.index?.fresh, true, '默认 brief 的 index.fresh 应为 true')
    const only = await callTool(client, 'jcode_impact', { name: 'find', limit: 1, summary_only: true })
    assert.equal(only.counts?.total, 2, `summary_only counts.total 应为 2：${clip(JSON.stringify(only.counts))}`)
    assert.equal(only.counts?.returned, 0, `summary_only 未返回明细，counts.returned 应为 0：${clip(JSON.stringify(only.counts))}`)
    assert.equal(only.counts?.expanded, false, 'summary_only counts.expanded 应为 false')
    assert.equal(only.counts?.has_more, true, 'summary_only counts.has_more 应为 true（limit:1）')
    assert.equal(only.counts?.total_scope, 'matched_results', 'summary_only counts.total_scope 应为 matched_results')
    assert.ok(typeof only.counts?.note === 'string' && only.counts.note.includes('summary_only') && only.counts.note.includes('next.cursor'), `summary_only counts.note 应说明如何展开：${clip(JSON.stringify(only.counts))}`)
    assert.equal(Object.hasOwn(only.counts, 'truncated'), false, 'summary_only counts 不应再混入内部 truncated 计数')
    assert.equal(Object.hasOwn(only.counts, 'pagination'), false, 'summary_only counts 不应再混入内部 pagination')
    assert.equal(only.evidence, undefined, `summary_only 不应返回 evidence：${clip(JSON.stringify(Object.keys(only)))}`)
    assert.equal(only.report, undefined, `summary_only 不应返回 report：${clip(JSON.stringify(Object.keys(only)))}`)
    assert.equal(only.references, undefined, 'summary_only 不应返回底层 references 明细')
    assert.equal(only.pagination, undefined, 'summary_only 不应返回底层 pagination')
    assert.equal(only.expanded, false, 'summary_only 顶层 expanded 应为 false')
    assert.equal(only.detail_omitted, true, 'summary_only 顶层 detail_omitted 应为 true')
    assert.equal(only.truncated, true, 'summary_only 仍有可展开结果时顶层 truncated 应为 true')
    assert.ok(Array.isArray(only.verify) && only.verify.every((line) => typeof line === 'string'), 'summary_only 应保留 verify[]')
    assert.ok(only.next && typeof only.next.cursor === 'string' && only.next.cursor.length > 0, 'summary_only counts.has_more=true 时应保留 next.cursor')
    assert.equal(only.index?.fresh, true, 'summary_only 应保留 index.fresh=true')
    assert.equal(only.index?.negative_claim_safe, true, 'summary_only 应保留 index.negative_claim_safe=true')
    assert.equal(typeof only.answer, 'string', 'summary_only 应保留 answer')
    const expandedFromSummary = await callTool(client, 'jcode_impact', { name: 'find', limit: 1, cursor: only.next.cursor })
    assert.equal(expandedFromSummary.report?.total, 2, '从 summary_only 游标展开后 report.total 应为 2')
    assert.equal(expandedFromSummary.report?.pagination?.offset, 0, '去掉 summary_only 展开必须从 offset 0 开始，不能跳过未展示的第一页')
    assert.equal(expandedFromSummary.evidence?.length, 1, '从 summary_only 游标展开第一页应返回 1 条 evidence')
    assert.deepEqual(expandedFromSummary.evidence, page1.evidence, '从 summary_only 游标展开的第一页应与普通 brief 第一页一致')
    assert.ok(expandedFromSummary.next?.cursor, '展开第一页后应仍能取得真实下一页游标')
    const onlySecond = await callTool(client, 'jcode_impact', { name: 'find', limit: 1, cursor: expandedFromSummary.next.cursor, summary_only: true })
    assert.equal(onlySecond.counts?.total, 2, 'summary_only 游标第二页 counts.total 仍应为 2')
    assert.equal(onlySecond.counts?.returned, 0, 'summary_only 游标第二页仍不返回明细行')
    assert.equal(onlySecond.counts?.has_more, false, 'summary_only 游标第二页 counts.has_more 应为 false')
    assert.equal(onlySecond.next, null, 'summary_only 游标第二页 next 应为 null')
    assert.equal(onlySecond.truncated, false, 'summary_only 游标第二页 truncated 应为 false')
    const verboseSecond = await callTool(client, 'jcode_impact', { name: 'find', limit: 1, cursor: expandedFromSummary.next.cursor, verbose: true })
    assert.equal(verboseSecond.report?.total, 2, '同一下一页游标切 verbose 后 report.total 仍应为 2')
    assert.deepEqual(verboseSecond.evidence, page2.evidence, '同一下一页游标切 verbose 不应跳过或重复证据')
    assert.ok(Array.isArray(verboseSecond.references) && verboseSecond.references.length === 1, '同一下一页游标切 verbose 应返回底层 references 明细')
    assert.equal(verboseSecond.answer, page2.answer, '同一下一页游标切 verbose 的 answer 应与普通 brief 末页一致')
    let cursorMismatch = null
    try {
      await callTool(client, 'jcode_impact', { name: 'load', limit: 1, cursor: expandedFromSummary.next.cursor })
    } catch (error) {
      cursorMismatch = error
    }
    assert.ok(cursorMismatch, '修改真实查询条件后复用 cursor 应返回明确错误')
    assert.ok(cursorMismatch.message.includes('cursor') && cursorMismatch.message.includes('不匹配'), `cursor 不匹配错误应说明 query 已变化：${clip(cursorMismatch.message)}`)
    console.log(`✓ core 档 brief 安全标记与 summary_only 通过：index.fresh=true / negative_claim_safe=true；默认 brief 一次返回 ${defaultBrief.evidence.length} 条证据；summary_only counts.total=${only.counts.total}/returned=${only.counts.returned}/expanded=${only.counts.expanded}/has_more=${only.counts.has_more}，无 evidence/report；去掉 summary_only 从 offset 0 展开并与 brief→verbose 复用游标一致；修改查询条件复用 cursor 被明确拒绝`)

    // verbose:true 同时返回 brief 信封与底层完整平铺字段（如顶层 references / total / has_more）。
    const verbose = await callTool(client, 'jcode_impact', { name: 'find', limit: 1, verbose: true })
    assert.equal(verbose.answer, page1.answer, 'verbose 响应应保留 brief.answer')
    assert.deepEqual(verbose.evidence, page1.evidence, 'verbose 响应应保留 brief.evidence')
    assert.deepEqual(verbose.next, page1.next, 'verbose 响应应保留 brief.next')
    assert.equal(verbose.truncated, true, 'verbose 响应应保留 brief.truncated')
    assert.ok(Array.isArray(verbose.references) && verbose.references.length === 1, `verbose 应同时带底层 references 数组：${clip(JSON.stringify(Object.keys(verbose)))}`)
    assert.equal(verbose.total, 2, `verbose 平铺字段 total 应为 2：${verbose.total}`)
    assert.equal(verbose.returned, 1, `verbose 平铺字段 returned 应为 1：${verbose.returned}`)
    assert.equal(verbose.has_more, true, `verbose 平铺字段 has_more 应为 true：${verbose.has_more}`)
    assert.equal(verbose.evidence_mode, 'symbol_usages', `verbose 应保留底层 evidence_mode：${verbose.evidence_mode}`)
    console.log(`✓ core 档 verbose 兼容通过：信封字段与底层平铺字段并存（references=${verbose.references.length}，total=${verbose.total}，evidence_mode=${verbose.evidence_mode}）`)

    // jcode_config 接受 key 别名（trace→config_key、bindings→config_prefix）。
    const traced = await callTool(client, 'jcode_config', { mode: 'trace', key: 'server.port' })
    assert.equal(traced.report?.total, 1, `jcode_config trace(key=server.port) report.total 应为 1：${clip(JSON.stringify(traced.report))}`)
    assert.equal(traced.report?.summary?.config_entries, 1, `trace 应命中 1 条配置项：${clip(JSON.stringify(traced.report?.summary))}`)
    assert.equal(traced.report?.summary?.config_entries_returned, 1, 'trace 本页返回 1 条配置项')
    assert.ok(Array.isArray(traced.evidence) && traced.evidence.length === 1, `trace evidence 应为 1 条：${clip(JSON.stringify(traced.evidence))}`)
    assert.ok(String(traced.evidence[0].file).endsWith('application.yml'), `trace evidence 应来自 application.yml：${traced.evidence[0].file}`)
    assert.equal(traced.evidence[0].line, 2, `trace evidence 行号应为 2：${traced.evidence[0].line}`)
    assert.equal(traced.evidence[0].kind, 'config_entries', `trace evidence.kind 应为 config_entries：${traced.evidence[0].kind}`)
    assert.ok(traced.answer.includes('配置查询（trace）找到 1 条结果'), `trace brief.answer 文案不符：${clip(traced.answer)}`)
    const bound = await callTool(client, 'jcode_config', { mode: 'bindings', key: 'server.port' })
    assert.ok(bound.answer.includes('配置查询（bindings）'), `bindings key 别名应正常返回 brief.answer：${clip(bound.answer)}`)
    assert.equal(bound.report?.total, 0, `该夹具没有 @ConfigurationProperties 绑定，bindings total 应为 0：${bound.report?.total}`)
    assert.equal(bound.next, null, 'bindings 无结果时 next 应为 null')
    console.log(`✓ core 档 jcode_config key 别名通过：trace(key=server.port)→${traced.report.total} 条（${traced.evidence[0].file}:${traced.evidence[0].line}），bindings(key=server.port)→${bound.report.total} 条，answer 均正常`)

    // ── 3.6.1：配置 brief 不丢已命中绑定证据；value_reads=0 只描述静态读取覆盖，不等价于配置未使用 ──
    const cacheTraced = await callTool(client, 'jcode_config', { mode: 'trace', key: 'app.cache.redis.enabled' })
    const cacheSummary = cacheTraced.report?.summary
    assert.ok(cacheSummary?.bindings >= 1, `trace(app.cache.redis.enabled) 应命中配置绑定：${clip(JSON.stringify(cacheSummary))}`)
    assert.ok(Array.isArray(cacheTraced.evidence) && cacheTraced.evidence.length >= 1, `命中绑定时 brief evidence 不应为空：${clip(JSON.stringify(cacheTraced.evidence))}`)
    const cacheBinding = cacheTraced.evidence.find((item) => item.kind === 'config_binding')
    assert.ok(cacheBinding, `brief evidence 应含 kind=config_binding：${clip(JSON.stringify(cacheTraced.evidence))}`)
    assert.equal(cacheBinding.match_type, 'parent_prefix', `子键 app.cache.redis.enabled 命中父绑定 app.cache 应标为 parent_prefix：${clip(JSON.stringify(cacheBinding))}`)
    assert.equal(cacheBinding.field_path, 'com.example.core.CacheProperties.redis', `绑定证据应保留完整字段路径（不得重复字段名）：${clip(JSON.stringify(cacheBinding))}`)
    assert.ok(String(cacheBinding.file).endsWith('CacheProperties.java') && cacheBinding.line > 0, `绑定证据应保留 file:line：${clip(JSON.stringify(cacheBinding))}`)
    assert.ok(cacheTraced.answer.includes('字段路径示例：com.example.core.CacheProperties.redis'), `trace answer 应直接给出完整字段路径示例：${clip(cacheTraced.answer)}`)
    assert.ok(!cacheTraced.answer.includes('redis.redis'), `trace answer 不应出现重复字段名：${clip(cacheTraced.answer)}`)
    assert.equal(cacheSummary.value_reads, 0, '夹具没有通过 getter 读取配置，value_reads 应为 0')
    assert.ok(String(cacheSummary.value_reads_note).includes('静态可解析'), `value_reads=0 应说明静态读取覆盖边界：${clip(JSON.stringify(cacheSummary.value_reads_note))}`)
    assert.ok(cacheTraced.answer.includes('parent_prefix') && !Object.hasOwn(cacheTraced, 'bindings'), `trace answer 应解释 parent_prefix，且 brief 不返回完整底层 bindings 列表：${clip(cacheTraced.answer)}`)
    console.log(`✓ 3.6.1 配置追踪证据通过：app.cache.redis.enabled → ${cacheBinding.field_path}（${cacheBinding.match_type}，${cacheBinding.file}:${cacheBinding.line}），value_reads=0 附静态读取边界说明`)

    // ── 3.6.1 收尾：父键承接不得冒充不存在的子键命中 ──
    const missingLeaf = await callTool(client, 'jcode_config', { mode: 'trace', key: 'app.cache.redis.no-such-leaf-jcodeindex' })
    assert.equal(missingLeaf.report?.summary?.bindings, 1, `不存在的子键应仅命中父绑定一次：${clip(JSON.stringify(missingLeaf.report?.summary))}`)
    assert.equal(missingLeaf.report?.summary?.parent_prefix_only, true, '仅有父键承接时必须标 parent_prefix_only=true')
    assert.ok(missingLeaf.answer.includes('仅父键前缀承接') && missingLeaf.answer.includes('未精确命中该子键') && missingLeaf.answer.includes('未证明该叶子键存在'), `不存在子键的 answer 必须明确未精确命中、未证明存在：${clip(missingLeaf.answer)}`)
    assert.equal(missingLeaf.answer.startsWith('配置查询（trace）找到'), false, `仅有父键承接时不得以“找到 N 条结果”开头：${clip(missingLeaf.answer)}`)
    console.log(`✓ 3.6.1 父键承接措辞通过：${clip(missingLeaf.answer, 136)}`)

    // ── 3.6.1 收尾：brief 展示上限省略 evidence 时必须披露，不能静默漏条 ──
    const manyTrace = await callTool(client, 'jcode_config', { mode: 'trace', key: 'app.cache.redis' })
    assert.ok(manyTrace.report?.total > 5, `app.cache.redis 应命中多于 5 条 evidence：${clip(JSON.stringify(manyTrace.report?.summary))}`)
    assert.equal(manyTrace.evidence.length, 5, 'trace brief 默认最多列出 5 条 evidence')
    assert.equal(manyTrace.evidence_truncated, true, '可列 evidence 超过 5 条时 brief 必须标 evidence_truncated=true')
    assert.equal(manyTrace.evidence_total, manyTrace.report.total, `evidence_total 应等于本页可列总条数 ${manyTrace.report.total}：实际 ${manyTrace.evidence_total}`)
    assert.equal(manyTrace.evidence_omitted, manyTrace.evidence_total - manyTrace.evidence.length, 'evidence_omitted 应等于可列总数减实际条数')
    assert.ok(typeof manyTrace.evidence_note === 'string' && manyTrace.evidence_note.includes('verbose:true') && manyTrace.evidence_note.includes('不表示这些结果不存在'), `省略 evidence 时须说明展示上限与完整查看方式：${clip(manyTrace.evidence_note)}`)
    assert.equal(manyTrace.truncated, false, '该查询分页未被截断，truncated=false 不应掩盖 evidence 展示省略')
    const manyTraceVerbose = await callTool(client, 'jcode_config', { mode: 'trace', key: 'app.cache.redis', verbose: true })
    assert.ok(Array.isArray(manyTraceVerbose.config_entries) && Array.isArray(manyTraceVerbose.bindings), 'verbose trace 应返回完整 config_entries 与 bindings 列表')
    assert.ok(manyTraceVerbose.config_entries.length + manyTraceVerbose.bindings.length >= manyTrace.evidence_total, 'verbose 完整列表应覆盖 brief 可列的全部条目')
    assert.equal(manyTraceVerbose.evidence_truncated, true, 'verbose 顶层 evidence 仍限 5 条时应继续标明 evidence_truncated')
    assert.ok(String(manyTraceVerbose.evidence_note).includes('config_entries') && String(manyTraceVerbose.evidence_note).includes('bindings'), 'verbose 的 evidence_note 应指明到哪些完整列表查看')
    console.log(`✓ 3.6.1 evidence 省略披露通过：app.cache.redis 共 ${manyTrace.evidence_total} 条、brief 列 ${manyTrace.evidence.length} 条、省略 ${manyTrace.evidence_omitted} 条；truncated=false 仍明确披露，verbose 可查全部`)

    // ── 3.6.1：同路径不同 HTTP 方法的路由必须有可区分的 handler 证据字段 ──
    const tagsRoutes = await callTool(client, 'jcode_routes', { query: '/core-demo/tags-header' })
    assert.equal(tagsRoutes.report?.total, 2, `同路径 GET/PUT 两条路由 total 应为 2：${clip(JSON.stringify(tagsRoutes.report))}`)
    assert.equal(tagsRoutes.evidence?.length, 2, 'jcode_routes 应返回两条证据')
    const routeMethods = new Set()
    const routeHandlers = new Set()
    const routeSymbols = new Set()
    for (const item of tagsRoutes.evidence) {
      assert.equal(item.full_path, '/core-demo/tags-header', `full_path 应是完整方法路径：${clip(JSON.stringify(item))}`)
      assert.equal(item.path, item.full_path, `path 应保留为 full_path 的别名：${clip(JSON.stringify(item))}`)
      assert.ok(Object.hasOwn(item, 'base_path') && (item.base_path === null || typeof item.base_path === 'string'), `route evidence 应保留 base_path（可为空串）：${clip(JSON.stringify(item))}`)
      assert.ok(typeof item.method_path === 'string' && item.method_path.length > 0, `route evidence 应保留方法级 method_path：${clip(JSON.stringify(item))}`)
      assert.equal(item.handler_resolved, true, `route evidence 应标注 handler 已解析：${clip(JSON.stringify(item))}`)
      assert.ok(item.handler_symbol_id > 0, `route evidence 应保留 handler 符号 ID：${clip(JSON.stringify(item))}`)
      assert.ok(typeof item.http_method === 'string' && typeof item.java_method === 'string', `route evidence 应带 HTTP 方法与 Java handler：${clip(JSON.stringify(item))}`)
      assert.ok(String(item.symbol).endsWith(item.java_method), `route evidence.symbol 应指向 handler 方法而不是 DTO：${clip(JSON.stringify(item))}`)
      routeMethods.add(item.http_method)
      routeHandlers.add(item.java_method)
      routeSymbols.add(item.symbol)
    }
    assert.deepEqual([...routeMethods].sort(), ['GET', 'PUT'], `路由方法应可区分 GET/PUT：${clip(JSON.stringify([...routeMethods]))}`)
    assert.deepEqual([...routeHandlers].sort(), ['readTagsHeader', 'writeTagsHeader'], `同路径的 handler 方法应可区分：${clip(JSON.stringify([...routeHandlers]))}`)
    assert.equal(routeSymbols.size, 2, '同控制器两条路由的 symbol 必须不同')
    console.log(`✓ 3.6.1 路由证据通过：GET/PUT /core-demo/tags-header 分别指向 ${[...routeHandlers].sort().join(' / ')}，携带 method_path、全路径、handler 方法及符号 ID`)

    // ── 3.6.1：死代码候选带稳定原因码、可读原因、复核分档；summary 带原因分布 ──
    const audit = await callTool(client, 'jcode_audit', { mode: 'all', include_uncertain: true, limit: 50 })
    const auditSummary = audit.report?.summary
    assert.ok(Array.isArray(auditSummary?.dead_code_reason_distribution) && auditSummary.dead_code_reason_distribution.length >= 1, `audit summary 应带死代码原因分布：${clip(JSON.stringify(auditSummary))}`)
    assert.ok(auditSummary.high_confidence + auditSummary.medium_confidence >= 1, `夹具已知 unused() 应给出中/高置信候选：${clip(JSON.stringify(auditSummary))}`)
    assert.ok(Object.hasOwn(auditSummary, 'uncertain_top_reasons') && Object.hasOwn(auditSummary, 'uncertain_top_reason_share'), 'audit summary 应带 uncertain 主要归因与占比')
    assert.ok(Array.isArray(audit.evidence) && audit.evidence.length >= 1, 'audit brief 应返回候选证据')
    for (const item of audit.evidence) {
      assert.ok(typeof item.reason_code === 'string' && item.reason_code.length > 0, `候选应带稳定 reason_code：${clip(JSON.stringify(item))}`)
      assert.ok(typeof item.reason_label === 'string' && item.reason_label.length > 0, `候选应带可读 reason_label：${clip(JSON.stringify(item))}`)
      assert.ok(typeof item.review_bucket === 'string' && item.review_bucket.length > 0 && item.review_priority >= 1, `候选应带复核分档与优先级：${clip(JSON.stringify(item))}`)
    }
    assert.ok(audit.answer.includes('原因分布') && (audit.answer.includes('默认折叠') || audit.answer.includes('已展开')), `audit answer 应说明原因分布与 uncertain 展开状态：${clip(audit.answer)}`)
    const auditHigh = await callTool(client, 'jcode_audit', { mode: 'all', min_confidence: 'high', summary_only: true, include_fields: true })
    assert.equal(auditHigh.counts?.returned, 0, 'audit summary_only 的 counts.returned 应为 0')
    assert.equal(auditHigh.counts?.expanded, false, 'audit summary_only 的 counts.expanded 应为 false')
    assert.equal(auditHigh.counts?.medium_confidence, 0, 'audit min_confidence=high 后的中置信候选数应为 0')
    assert.equal(auditHigh.counts?.filters?.min_confidence, 'high', 'audit 过滤条件应回显实际生效的 min_confidence')
    assert.ok(auditHigh.counts?.all_candidates_total >= auditHigh.counts?.total_candidates, 'audit 应区分过滤前总候选与过滤后候选')
    assert.ok(Array.isArray(auditHigh.counts?.dead_code_reason_distribution) && auditHigh.counts.dead_code_reason_distribution.length >= 1, 'audit summary_only 的 counts 也应带原因分布')
    assert.equal(auditHigh.evidence, undefined, 'audit summary_only 不应返回 evidence 明细')
    assert.ok(auditHigh.answer.includes('原因分布') && auditHigh.answer.includes('uncertain'), 'audit summary_only answer 应说明原因分布与 uncertain 折叠状态')
    console.log(`✓ 3.6.1 审计原因与筛选通过：${audit.evidence.length} 条证据带 reason_code/reason_label/review_bucket/review_priority；原因分布 ${auditSummary.dead_code_reason_distribution.length} 类；min_confidence=high 后中置信 0 条，过滤前 ${auditHigh.counts.all_candidates_total} / 过滤后 ${auditHigh.counts.total_candidates}`)

    // ── 3.6.1 收尾：零匹配审计不返回辅助诊断列表的 cursor ──
    const auditEmpty = await callTool(client, 'jcode_audit', { mode: 'all', reason: 'no_such_reason_jcodeindex_check', summary_only: true })
    assert.equal(auditEmpty.counts?.total_candidates, 0, `不存在的 reason 过滤后候选应为 0：${clip(JSON.stringify(auditEmpty.counts))}`)
    assert.ok(auditEmpty.counts?.filtered_out_candidates > 0, '过滤掉别的候选时仍应显示 filtered_out_candidates 供解释')
    assert.equal(auditEmpty.counts?.has_more, false, '零匹配审计 summary_only counts.has_more 必须为 false')
    assert.equal(auditEmpty.next, null, '零匹配审计 summary_only next 必须为 null，不指向辅助诊断列表')
    assert.equal(auditEmpty.truncated, false, '零匹配审计 summary_only truncated 必须为 false')
    assert.ok(String(auditEmpty.counts?.note).includes('matched_results') && String(auditEmpty.counts?.note).includes('filtered_out_candidates'), `零匹配 counts.note 应说明 matched_results 与过滤诊断边界：${clip(auditEmpty.counts?.note)}`)
    const auditEmptyBrief = await callTool(client, 'jcode_audit', { mode: 'all', reason: 'no_such_reason_jcodeindex_check', summary_only: false })
    assert.equal(auditEmptyBrief.next, null, '零匹配审计 brief next 必须为 null')
    assert.equal(auditEmptyBrief.truncated, false, '零匹配审计 brief truncated 必须为 false')
    assert.ok(Array.isArray(auditEmptyBrief.evidence) && auditEmptyBrief.evidence.length === 0, '零匹配审计 brief evidence 应为空，不混入辅助诊断列表')
    console.log(`✓ 3.6.1 零匹配审计游标通过：过滤前 ${auditEmpty.counts.all_candidates_total}、过滤后 0；brief/summary_only 均 next=null、has_more=false、truncated=false`)

    // ── 3.6.1：安全零结果不再只靠调用方从空数组猜测，answer 直接解释否定边界与 verify ──
    const zeroRoute = await callTool(client, 'jcode_routes', { query: '/this-route-does-not-exist-xyz' })
    assert.equal(zeroRoute.report?.total, 0, '不存在的路由 total 应为 0')
    assert.deepEqual(zeroRoute.evidence, [], '零命中路由 evidence 应为空数组')
    assert.equal(zeroRoute.index?.fresh, true, '零命中的否定结论必须基于新鲜索引')
    assert.equal(zeroRoute.index?.negative_claim_safe, true, '完整 AST 且新鲜索引的零命中应标可安全否定')
    assert.ok(zeroRoute.answer.includes('可作为否定证据') && zeroRoute.answer.includes('verify'), `零结果 answer 应给出否定结论及 verify 复核边界：${clip(zeroRoute.answer)}`)
    assert.ok(typeof zeroRoute.evidence_note === 'string' && zeroRoute.evidence_note.includes('零命中'), `零结果应说明 evidence 为空的原因：${clip(zeroRoute.evidence_note)}`)
    const zeroConfig = await callTool(client, 'jcode_config', { mode: 'trace', key: 'no.such.key' })
    assert.ok(typeof zeroConfig.answer === 'string' && (zeroConfig.answer.includes('可作为否定证据') || zeroConfig.answer.includes('不能作为否定证据')) && zeroConfig.answer.includes('negative_claim_safe'), `零结果配置查询应在 answer 中说明否定证据安全性：${clip(zeroConfig.answer)}`)
    console.log('✓ 3.6.1 零结果解释通过：路由零命中 answer 直接给出“可作为否定证据”与 verify 边界，evidence_note 说明零命中；配置零命中 answer 明示 negative_claim_safe 条件')

    // 非法参数/档位限制由 MCP 顶层 JSON-RPC error 返回，插件/客户端读取可读 error.message。
    let fieldsError = null
    try {
      await callTool(client, 'jcode_impact', { name: 'find', fields: ['nope_xyz'] })
    } catch (error) {
      fieldsError = error
    }
    assert.ok(fieldsError, 'fields 含未知字段应抛错')
    assert.ok(fieldsError.message.includes('-32602') && fieldsError.message.includes('Invalid params') && fieldsError.message.includes('invalid_fields') && fieldsError.message.includes('nope_xyz'), `fields 错误应为可读的顶层 JSON-RPC error（-32602 Invalid params）：${clip(fieldsError.message)}`)
    let rawToolError = null
    try {
      await callTool(client, 'find_symbol', { query: 'find' })
    } catch (error) {
      rawToolError = error
    }
    assert.ok(rawToolError, 'core 档直接调用底层工具应抛错')
    assert.ok(rawToolError.message.includes('-32602') && rawToolError.message.includes('tool_not_available_in_core_profile'), `core 档底层工具错误应为 -32602 tool_not_available_in_core_profile：${clip(rawToolError.message)}`)
    console.log(`✓ core 档错误形态通过：fields=invalid_fields → ${clip(fieldsError.message.replace(/^.*返回 /, ''), 72)}；find_symbol → ${clip(rawToolError.message.replace(/^.*返回 /, ''), 60)}`)

    // ── 3.1.0 核心能力：audit CLI 生成 MD+JSON 报告（report_schema_version=1）与退出码 2/3 ──
    const reportsDir = resolveReportsDir(dir)
    const auditRun = spawnSync(javaPath, auditCliArgs({
      jarPath: BUNDLED_JAR,
      kind: 'all',
      format: 'both',
      projectRoot: dir,
      dataDir: join(dir, '.jindexer'),
      outDir: reportsDir,
    }), { cwd: dir, env: { ...process.env }, encoding: 'utf8', timeout: 180_000 })
    assert.equal(auditRun.status, 0, `audit all --format both 应退出 0：status=${auditRun.status} signal=${auditRun.signal} stderr=${clip(auditRun.stderr ?? '', 500)}`)
    const receiptLines = String(auditRun.stdout ?? '').trim().split(/\r?\n/).filter((line) => line.trim() !== '')
    let receipt = null
    try {
      receipt = JSON.parse(receiptLines[receiptLines.length - 1])
    } catch (error) {
      assert.fail(`audit CLI stdout 末行应为 JSON 回执：${clip(auditRun.stdout ?? '', 400)}（${error.message}）`)
    }
    assert.equal(receipt?.ok, true, `audit 回执 ok 应为 true：${clip(JSON.stringify(receipt))}`)
    assert.equal(receipt?.exit_code, 0, `audit 回执 exit_code 应为 0：${clip(JSON.stringify(receipt))}`)
    assert.equal(receipt?.kind, 'all', `audit 回执 kind 应为 all：${clip(JSON.stringify(receipt))}`)
    assert.equal(receipt?.format, 'both', `audit 回执 format 应为 both：${clip(JSON.stringify(receipt))}`)
    assert.equal(receipt?.report_schema_version, 1, `audit 回执 report_schema_version 应为 1：${clip(JSON.stringify(receipt))}`)
    assert.equal(typeof receipt?.findings_total, 'number', `audit 回执 findings_total 应为数字：${clip(JSON.stringify(receipt))}`)
    assert.ok(Array.isArray(receipt?.files) && receipt.files.length === 2, `audit all --format both 应回执 2 个报告文件：${clip(JSON.stringify(receipt))}`)
    const listedReports = listReports(reportsDir)
    assert.equal(listedReports.length, 2, `报告目录应列出 2 个 MD/JSON 文件（实际 ${clip(JSON.stringify(listedReports))}）`)
    assert.ok(listedReports.some((item) => item.format === 'md') && listedReports.some((item) => item.format === 'json'), `报告目录应同时含 MD 与 JSON：${clip(JSON.stringify(listedReports))}`)
    let jsonReport = null
    for (const file of receipt.files) {
      assert.ok(existsSync(file), `审计回执中的报告文件应存在：${file}`)
      assert.ok(statSync(file).size > 0, `审计报告文件不应为空：${file}`)
      const name = basename(file)
      const text = readReportText(reportsDir, name)
      assert.ok(text.length > 0, `读取报告应返回非空文本：${name}`)
      if (name.endsWith('.json')) {
        jsonReport = JSON.parse(text)
        assert.equal(jsonReport.report_schema_version, 1, `JSON 报告 report_schema_version 应为 1：${jsonReport.report_schema_version}`)
        assert.equal(jsonReport.kind, 'all', `JSON 报告 kind 应为 all：${jsonReport.kind}`)
      } else {
        assert.ok(text.includes('JCodeIndex') || text.includes('#') || text.includes('审计'), `Markdown 报告应为可读文本：${clip(text, 120)}`)
      }
    }
    assert.ok(jsonReport, 'audit all --format both 应生成可解析的 JSON 报告')
    console.log(`✓ audit CLI（all/both）通过：退出 0，回执 ok/exit_code=${receipt.exit_code}/report_schema_version=${receipt.report_schema_version}/findings_total=${receipt.findings_total}，MD+JSON 报告各 1 份已写出并可读（json kind=${jsonReport.kind}）`)

    // 非法审计类型 → 退出码 2、stdout 为空、stderr 有参数错误。
    const badAudit = spawnSync(javaPath, ['-jar', BUNDLED_JAR, 'audit', 'not-a-kind', '--project-root', dir], { cwd: dir, env: { ...process.env }, encoding: 'utf8', timeout: 60_000 })
    assert.equal(badAudit.status, 2, `未知审计类型应退出 2：status=${badAudit.status} stderr=${clip(badAudit.stderr ?? '', 400)}`)
    assert.equal(String(badAudit.stdout ?? '').trim(), '', `审计参数错误时 stdout 应为空：${clip(badAudit.stdout ?? '', 160)}`)
    assert.ok(String(badAudit.stderr ?? '').includes('[audit] 参数错误'), `审计参数错误 stderr 应含 [audit] 参数错误：${clip(badAudit.stderr ?? '', 300)}`)
    console.log('✓ audit CLI 参数错误通过：未知审计类型退出 2，stdout 为空，stderr 含 [audit] 参数错误')

    // 未建索引的项目 → 退出码 3、不生成报告、不创建数据库，失败回执 error=index_unavailable。
    const noIndexDir = join(tempRoot, 'audit-no-index')
    mkdirSync(noIndexDir, { recursive: true })
    writeFixture(noIndexDir, 'src/main/java/com/example/empty/Demo.java', ['package com.example.empty;', 'public class Demo {}', ''].join('\n'))
    const noIndexReports = resolveReportsDir(noIndexDir)
    const unavailableAudit = spawnSync(javaPath, auditCliArgs({
      jarPath: BUNDLED_JAR,
      kind: 'dead-code',
      format: 'json',
      projectRoot: noIndexDir,
      dataDir: join(noIndexDir, '.jindexer'),
      outDir: noIndexReports,
    }), { cwd: noIndexDir, env: { ...process.env }, encoding: 'utf8', timeout: 60_000 })
    assert.equal(unavailableAudit.status, 3, `未建索引项目审计应退出 3：status=${unavailableAudit.status} stderr=${clip(unavailableAudit.stderr ?? '', 400)}`)
    const failLines = String(unavailableAudit.stdout ?? '').trim().split(/\r?\n/).filter((line) => line.trim() !== '')
    let failReceipt = null
    try {
      failReceipt = JSON.parse(failLines[failLines.length - 1])
    } catch (error) {
      assert.fail(`未建索引时 stdout 应打印失败 JSON 回执：${clip(unavailableAudit.stdout ?? '', 300)}（${error.message}）`)
    }
    assert.equal(failReceipt?.ok, false, `失败回执 ok 应为 false：${clip(JSON.stringify(failReceipt))}`)
    assert.equal(failReceipt?.exit_code, 3, `失败回执 exit_code 应为 3：${clip(JSON.stringify(failReceipt))}`)
    assert.equal(failReceipt?.error, 'index_unavailable', `失败回执 error 应为 index_unavailable：${clip(JSON.stringify(failReceipt))}`)
    assert.ok(Array.isArray(failReceipt?.files) && failReceipt.files.length === 0, `失败回执 files 应为空数组：${clip(JSON.stringify(failReceipt))}`)
    assert.equal(listReports(noIndexReports).length, 0, '退出码 3 时不应生成任何审计报告')
    assert.equal(existsSync(join(noIndexDir, '.jindexer', 'index.db')), false, '退出码 3 时不应创建索引数据库')
    assert.ok(String(unavailableAudit.stderr ?? '').includes('[audit]'), `退出码 3 时 stderr 应含 [audit] 前缀：${clip(unavailableAudit.stderr ?? '', 300)}`)
    console.log(`✓ audit CLI 无索引通过：退出 3，失败回执 error=${failReceipt.error}、files=[]，未生成报告/数据库，stderr 带 [audit]`)
  } catch (error) {
    const log = client.stderr().trim()
    if (log) console.error(`--- JCodeIndex stderr（末尾）---\n${clip(log, 3000)}`)
    throw error
  } finally {
    await client.close()
  }

  // 非法 tool_profile 环境变量不会被忽略回落 full，而是核心启动失败并输出可读错误。
  const badPlan = { ...plan, env: { ...plan.env, JINDEX_TOOL_PROFILE: 'not-a-profile' } }
  const badClient = startClient(badPlan, 'bad-profile')
  try {
    let startError = null
    try {
      await badClient.request('initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
      clientInfo: { name: 'dsh-jcodeindex-smoke', version: '1.14.0' },
      }, 8000)
    } catch (error) {
      startError = error
    }
    assert.ok(startError, '非法 JINDEX_TOOL_PROFILE 应使核心拒绝启动（initialize 不得成功）')
    const exitState = await badClient.exitState()
    assert.notEqual(exitState.code, 0, `非法 JINDEX_TOOL_PROFILE 应以非零码退出：${JSON.stringify(exitState)}`)
    const stderr = badClient.stderr()
    assert.ok(stderr.includes('JINDEX_TOOL_PROFILE') && stderr.includes('tool_profile 只能是 full 或 core'), `非法档位应在 stderr 报出可读错误：${clip(stderr, 400)}`)
    console.log(`✓ 非法 JINDEX_TOOL_PROFILE 被核心拒绝：exit code=${exitState.code}，stderr 含“配置文件无效 (JINDEX_TOOL_PROFILE): tool_profile 只能是 full 或 core，实际为: not-a-profile”`)
  } finally {
    await badClient.close()
  }
}

/**
 * 3.5.0+ 核心能力：auto_refresh（默认 true）的首次查询小增量等待，以及重载后的 fresh / job 元数据（3.6.1 沿用）。
 * 使用独立的夹具并在启动前写入 `watch.enabled: false` 关闭核心的文件监视器，否则文件事件会自动增量索引，
 * 无法确定性地观察到“stale 入口触发 auto_refresh”的路径。3.5.0+ 对 1–8 个文件的小增量最多等待 3 秒：
 * 预算内成功时首次 jcode_impact 直接返回 fresh 与新增引用；冷盘上若超过预算，必须如实返回
 * stale/refreshing 与 job_id，不能假称 fresh。随后用 jcode_index status 确认任务收尾，再验证新索引可见。
 */
async function runAutoRefresh(tempRoot, homeDir, javaPath) {
  const dir = join(tempRoot, 'auto-demo')
  writeFixture(dir, '.jindexer/config.yaml', ['# smoke: 关闭文件监视，只保留 auto_refresh 入口触发路径', 'watch:', '  enabled: false', 'auto_refresh: true', ''].join('\n'))
  writeFixture(dir, 'src/main/java/com/example/auto/UserService.java', [
    'package com.example.auto;',
    '',
    'public class UserService {',
    '    private final UserRepo repo;',
    '    public UserService(UserRepo repo) { this.repo = repo; }',
    '    public String load(long id) { return repo.find(id); }',
    '    public String other(long id) { return repo.find(id + 1); }',
    '    public String unused() { return "x"; }',
    '}',
    '',
  ].join('\n'))
  writeFixture(dir, 'src/main/java/com/example/auto/UserRepo.java', [
    'package com.example.auto;',
    '',
    'public class UserRepo {',
    '    public String find(long id) { return "u" + id; }',
    '}',
    '',
  ].join('\n'))
  const plan = resolveLaunchPlan(
    { projectRoot: dir, jarPath: BUNDLED_JAR, javaPath },
    { cwd: tempRoot, env: { ...process.env, DSH_HOME: homeDir }, homeDir },
  )
  assert.equal(plan.env.JINDEX_TOOL_PROFILE, 'core')
  const client = startClient(plan, 'auto-refresh')
  try {
    await initialize(client, 'auto-refresh')

    const started = await callTool(client, 'jcode_index', { mode: 'reindex' }, REQUEST_TIMEOUT_MS, true)
    const jobId = started.report?.job_id ?? started.report?.job?.job_id
    assert.ok(typeof jobId === 'string' && jobId.length > 0, `auto_refresh 夹具 reindex 应返回 job_id：${clip(JSON.stringify(started.report))}`)
    let job = null
    const deadline = Date.now() + 120_000
    while (Date.now() < deadline) {
      await new Promise((resolveWait) => setTimeout(resolveWait, 300))
      const status = await callTool(client, 'jcode_index', { mode: 'status', job_id: jobId }, REQUEST_TIMEOUT_MS, true)
      job = status.report?.job ?? null
      if (job && (job.status === 'succeeded' || job.status === 'failed')) break
    }
    assert.ok(job, 'auto_refresh 夹具的 reindex 任务应可查询到')
    assert.equal(job.status, 'succeeded', `auto_refresh 夹具 reindex 应成功：${clip(JSON.stringify(job))}`)
    const ready = await callTool(client, 'jcode_index', {}, REQUEST_TIMEOUT_MS, true)
    assert.equal(ready.report?.state, 'fresh', `auto_refresh 夹具初始索引应 fresh：${ready.report?.state}`)
    assert.equal(ready.report?.ast_usage_complete, true, 'auto_refresh 夹具初始 AST 证据应完整')
    const before = await callTool(client, 'jcode_impact', { name: 'find', limit: 5 }, REQUEST_TIMEOUT_MS, true)
    assert.equal(before.index?.state, 'fresh', `修改前 jcode_impact 的 index.state 应 fresh：${clip(JSON.stringify(before.index))}`)
    assert.equal(before.index?.refreshing, false, `修改前 jcode_impact 的 index.refreshing 应 false：${clip(JSON.stringify(before.index))}`)
    assert.equal(before.report?.total, 2, `修改前 find 引用总数应为 2：${clip(JSON.stringify(before.report))}`)

    // 等 mtime 明显晚于 lastIndexedAt 后修改已索引源文件；watcher 关闭，索引保持 stale。
    // 首次 fresh 查询会让核心 IndexHealthAssessor 缓存评估结果 3 秒（DEFAULT_TTL_MS=3000），
    // 必须等缓存过期再改写，否则入口 auto_refresh 看到的仍是缓存的 fresh 而不会调度刷新。
    await new Promise((resolveWait) => setTimeout(resolveWait, 3300))
    writeFixture(dir, 'src/main/java/com/example/auto/UserService.java', [
      'package com.example.auto;',
      '',
      'public class UserService {',
      '    private final UserRepo repo;',
      '    public UserService(UserRepo repo) { this.repo = repo; }',
      '    public String load(long id) { return repo.find(id); }',
      '    public String other(long id) { return repo.find(id + 1); }',
      '    public String createdLater(long id) { return repo.find(id + 2); }',
      '    public String unused() { return "x"; }',
      '}',
      '',
    ].join('\n'))
    // 3.5.0+：单文件小增量命中有限等待，预算内完成时首次业务查询直接看到新索引；不再返回 stale/index_notice。
    const firstAfterEdit = await callTool(client, 'jcode_impact', { name: 'find', limit: 5 }, REQUEST_TIMEOUT_MS, true)
    if (firstAfterEdit.index?.state === 'fresh') {
      assert.equal(firstAfterEdit.index?.refreshing, false, `首次查询等待成功后 brief.index.refreshing 应为 false：${clip(JSON.stringify(firstAfterEdit.index))}`)
      assert.equal(firstAfterEdit.index?.refresh_status, 'succeeded', `首次查询应展示本轮刷新 refresh_status=succeeded：${clip(JSON.stringify(firstAfterEdit.index))}`)
      assert.ok(typeof firstAfterEdit.index?.job_id === 'string' && firstAfterEdit.index.job_id.length > 0, `首次查询应保留可追溯的增量 job_id：${clip(JSON.stringify(firstAfterEdit.index))}`)
      assert.equal(Object.prototype.hasOwnProperty.call(firstAfterEdit, 'index_notice'), false, `首次查询等待成功后不应再出现 index_notice：${clip(JSON.stringify(firstAfterEdit.index_notice))}`)
      assert.equal(firstAfterEdit.report?.total, 3, `首次查询应直接基于新索引看到 3 条引用（含 createdLater）：${clip(JSON.stringify(firstAfterEdit.report?.total))}`)
      assert.ok(firstAfterEdit.answer.includes('找到 3 条引用'), `首次查询答案应反映刷新后的 3 条引用：${clip(firstAfterEdit.answer)}`)
      console.log(`✓ auto_refresh 小增量首查等待通过（watch.enabled=false）：修改源文件后首次 jcode_impact 返回 index.state=${firstAfterEdit.index.state}、refreshing=${firstAfterEdit.index.refreshing}、refresh_status=${firstAfterEdit.index.refresh_status}、job_id=${firstAfterEdit.index.job_id}、total=${firstAfterEdit.report.total}`)
    } else {
      // 冷盘/高负载下小增量可能超过 3 秒预算：契约允许非阻塞降级，但必须诚实携带刷新状态与 job_id，
      // 不能标记 fresh / negative_claim_safe。SQLite WAL 允许读请求看到刷新任务在收尾前已提交的新行，
      // 因而非阻塞的 latest-safe 视图可能是旧总数 2，也可能已读到提交后的总数 3；两者都不代表本轮刷新已终结。
      assert.equal(firstAfterEdit.index?.state, 'stale', `首次查询预算耗尽时应如实返回 stale：${clip(JSON.stringify(firstAfterEdit.index))}`)
      assert.equal(firstAfterEdit.index?.refreshing, true, `预算耗尽且任务仍在跑时 brief.index.refreshing 应为 true：${clip(JSON.stringify(firstAfterEdit.index))}`)
      assert.equal(firstAfterEdit.index?.refresh_status, 'running', `预算耗尽且任务仍在跑时 refresh_status 应为 running：${clip(JSON.stringify(firstAfterEdit.index))}`)
      assert.ok(typeof firstAfterEdit.index?.job_id === 'string' && firstAfterEdit.index.job_id.length > 0, `预算耗尽时也必须保留可追溯的增量 job_id：${clip(JSON.stringify(firstAfterEdit.index))}`)
      assert.ok(firstAfterEdit.index?.negative_claim_safe === false, `预算耗尽时旧索引不得标记 negative_claim_safe：${clip(JSON.stringify(firstAfterEdit.index))}`)
      assert.ok(firstAfterEdit.report?.total === 2 || firstAfterEdit.report?.total === 3, `预算耗尽后的非阻塞结果应来自已提交索引（旧 2 条或已提交新 3 条）：${clip(JSON.stringify(firstAfterEdit.report?.total))}；index=${clip(JSON.stringify(firstAfterEdit.index))}`)
      assert.ok(firstAfterEdit.answer.includes(`找到 ${firstAfterEdit.report.total} 条引用`), `非阻塞 answer 应与本次实际读到的证据计数一致：${clip(firstAfterEdit.answer)}`)
      assert.ok(firstAfterEdit.hasOwnProperty('index_notice'), `预算耗尽时非阻塞降级应带 index_notice：${clip(JSON.stringify(firstAfterEdit))}`)
      console.log(`✓ auto_refresh 小增量首查按契约降级（watch.enabled=false，3 秒预算未返回 fresh）：index.state=${firstAfterEdit.index.state}、refreshing=${firstAfterEdit.index.refreshing}、refresh_status=${firstAfterEdit.index.refresh_status}、job_id=${firstAfterEdit.index.job_id}、非阻塞视图 total=${firstAfterEdit.report.total}；继续等待后台完成`)
    }

    // jcode_index 不触发自动刷新；轮询它确认后台任务已收尾，随后业务查询仍为 fresh、index_notice 消失且看到新增引用。
    let settled = null
    const refreshDeadline = Date.now() + 120_000
    while (Date.now() < refreshDeadline) {
      await new Promise((resolveWait) => setTimeout(resolveWait, 300))
      const status = await callTool(client, 'jcode_index', { mode: 'status' }, REQUEST_TIMEOUT_MS, true)
      settled = status.report ?? null
      // 核心在增量刷新末尾先让健康度缓存失效、再标记任务成功并在 finally 中清理活动任务；
      // 仅凭 state=fresh 可能撞上“索引已写完但任务尚未收尾”的窗口（随后 business facade 仍会看到 refreshing=true）。
      // 因此等到 status 的 indexing/refreshing 也都不再为 true，再稍等 finally 清理完成。
      if (settled && settled.state === 'fresh' && settled.ast_usage_complete === true
        && settled.indexing !== true && settled.refreshing !== true) {
        await new Promise((resolveWait) => setTimeout(resolveWait, 250))
        break
      }
    }
    assert.ok(settled, 'jcode_index status 应返回索引状态 report')
    assert.equal(settled.state, 'fresh', `自动刷新完成后 jcode_index status 应为 fresh：${clip(JSON.stringify({ state: settled.state, indexing: settled.indexing, notice: settled.notice, job: settled.job }))}`)
    assert.equal(settled.ast_usage_complete, true, `自动刷新完成后 AST 证据应完整：${clip(JSON.stringify(settled))}`)
    const afterRefresh = await callTool(client, 'jcode_impact', { name: 'find', limit: 5 }, REQUEST_TIMEOUT_MS, true)
    assert.equal(afterRefresh.index?.state, 'fresh', `自动刷新后再次查询 brief.index.state 应为 fresh：${clip(JSON.stringify(afterRefresh.index))}`)
    assert.equal(afterRefresh.index?.refreshing, false, `自动刷新完成后 brief.index.refreshing 应为 false：${clip(JSON.stringify(afterRefresh.index))}`)
    assert.equal(Object.prototype.hasOwnProperty.call(afterRefresh, 'index_notice'), false, `fresh 且无后台任务时 brief 不应带 index_notice：${clip(JSON.stringify(afterRefresh.index_notice))}`)
    assert.equal(afterRefresh.report?.total, 3, `自动刷新后 find 引用总数应更新为 3（新增 createdLater 中一处调用）：${clip(JSON.stringify(afterRefresh.report))}`)
    console.log(`✓ auto_refresh 任务收尾通过：轮询 jcode_index status 为 fresh/AST 完整且无活动任务；再次 jcode_impact find total=${afterRefresh.report.total}、refreshing=${afterRefresh.index.refreshing}、index_notice 已消失`)
  } catch (error) {
    const log = client.stderr().trim()
    if (log) console.error(`--- JCodeIndex stderr（auto-refresh 末尾）---\n${clip(log, 12000)}`)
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
    await runCoreProfile(tempRoot, homeDir, resolved.javaPath)
    await runAutoRefresh(tempRoot, homeDir, resolved.javaPath)
    await runMultiProject(tempRoot, homeDir, resolved.javaPath)
    console.log('✓ smoke 全部通过（full 档单/多项目 + 默认 core 档 facade，真实 JCodeIndex 3.9.1 进程）')
  } catch (error) {
    console.error(`✗ smoke 失败：${error.stack ?? error}`)
    process.exitCode = 1
  } finally {
    rmSync(tempRoot, { recursive: true, force: true })
  }
}

await main()
