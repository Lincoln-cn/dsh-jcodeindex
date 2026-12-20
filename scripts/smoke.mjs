#!/usr/bin/env node
// End-to-end smoke test: launches the real bundled JCodeIndex MCP server (Java 21 stdio)
// on two throwaway sample projects and drives it over JSON-RPC:
//   single-project mode and multi-project mode (generated workspace config).
// Run: npm run smoke
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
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
    clientInfo: { name: 'dsh-jcodeindex-smoke', version: '0.8.0' },
  })
  assert.equal(result?.serverInfo?.name, 'java-code-indexer', 'serverInfo.name 应为 java-code-indexer')
  assert.equal(typeof result.serverInfo.version, 'string')
  assert.ok(result.serverInfo.version.length > 0, 'serverInfo.version 不应为空')
  assert.equal(result.serverInfo.version, '2.9.0', 'serverInfo.version 应为随包核心 2.9.0')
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
  assert.equal(health.version, '2.9.0', 'health.version 应为随包核心 2.9.0')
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
    assert.equal(status.index_format_version, '4')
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
    // 2.8.0：非法参数返回 JSON-RPC 顶层 error（-32603，message 以 "Tool execution failed: " 开头并含可读的参数错误），不再是 result.isError。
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
          return /JSON-RPC 错误 -32603/.test(message) && /Tool execution failed:/.test(message) && pattern.test(message)
        },
        `2.8.0 非法参数应返回 JSON-RPC 顶层 error（可读 error.message）：${name} ${JSON.stringify(args)}`,
      )
    }
    console.log(`✓ 2.8.0/2.9.0 依赖/配置/错误语义通过：find_dependencies total=${depsAll.total}（POM ${pomDeps.total} + GRADLE ${gradleDeps.total} + IVY ${ivyDeps.total}，命名参数 named-args@${depByArtifact.get('named-args').version}，属性版本 property-version@${depByArtifact.get('property-version').version}，runtimeOnly→${depByArtifact.get('runtime-only').scope} / compileOnly→${depByArtifact.get('compile-only').scope} / testImplementation→${depByArtifact.get('test-only').scope}，IVY conf→scope：compile→${depByArtifact.get('ivy-compile').scope} / test→${depByArtifact.get('ivy-test').scope} / runtime→${depByArtifact.get('ivy-runtime').scope} / provided→${depByArtifact.get('ivy-provided').scope}，缺 org 回退 ${depByArtifact.get('ivy-default-org').group_id}@${depByArtifact.get('ivy-default-org').version}，notice 说明 Ant 静态解析限制），分页 limit=2 → total=${depsPage.total}、next_offset=${depsPage.next_offset}；search_config query=server total=${configFirst.total}，两页 returned=${configFirst.returned}+${configSecond.returned}，next_offset=${configFirst.next_offset}，content=整份原文；2.9.0 YAML 同名叶子行号 first.name=${yamlEntries.get('first.name').line}/second.name=${yamlEntries.get('second.name').line}，.properties 续行="${propEntries.get('first').value}"(line ${propEntries.get('first').line})、\\uXXXX→${propEntries.get('unicode').value}，.env export/#片段/引号内 #/空值解析正确；非法 dep_type 与 limit 均返回顶层 JSON-RPC error 且 message 可读`)

    // 2.7.0 工作区变更端到端：修改已跟踪文件 → index_status/health 报 stale + worktree_changed（索引摘要与当前摘要不同）。
    writeFileSync(join(demoDir, calculatorRel), calculatorSource.replace('return a + b;', 'return a + b + 1;'), 'utf8')
    let dirtyStatus = null
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 700))
      dirtyStatus = await callTool(client, 'index_status', {}, REQUEST_TIMEOUT_MS, true)
      if (dirtyStatus.state === 'stale' && dirtyStatus.detection === 'worktree_changed') break
    }
    assert.equal(dirtyStatus?.state, 'stale', `修改文件后 index_status.state 应为 stale：${clip(JSON.stringify(dirtyStatus))}`)
    assert.equal(dirtyStatus?.detection, 'worktree_changed', `未提交的工作区修改应被识别为 worktree_changed：detection=${dirtyStatus?.detection}`)
    assert.equal(typeof dirtyStatus.index_worktree_digest, 'string', 'stale 时应返回建索引时的脏文件摘要')
    assert.equal(typeof dirtyStatus.current_worktree_digest, 'string', 'stale 时应返回当前脏文件摘要')
    assert.notEqual(dirtyStatus.index_worktree_digest, dirtyStatus.current_worktree_digest, '工作区变更后建索引摘要与当前摘要应不同')
    assert.ok(Number(dirtyStatus.current_worktree_dirty_files) >= 1, `current_worktree_dirty_files=${dirtyStatus.current_worktree_dirty_files}`)
    assert.ok(dirtyStatus.index_commit_line.includes('索引状态 stale'), `stale 时 index_commit_line 应带过期提示：${dirtyStatus.index_commit_line}`)
    const dirtyHealth = await callTool(client, 'health')
    const dirtyHealthStats = Array.isArray(dirtyHealth.project_stats) ? dirtyHealth.project_stats[0] : null
    assert.equal(dirtyHealthStats?.state, 'stale', `工作区变更后 health.project_stats[].state 应为 stale：${dirtyHealthStats?.state}`)
    assert.equal(dirtyHealthStats?.detection, 'worktree_changed', `工作区变更后 health.project_stats[].detection 应为 worktree_changed：${dirtyHealthStats?.detection}`)
    assert.ok(Number(dirtyHealth.stale_projects) >= 1, `工作区变更后 health.stale_projects 应 >= 1：${dirtyHealth.stale_projects}`)
    assert.equal(Number(dirtyHealth.ready_projects), 0, `工作区变更后 health.ready_projects 应为 0：${dirtyHealth.ready_projects}`)
    assert.equal(typeof dirtyHealthStats?.index_commit_line, 'string', 'health.project_stats[] 应带 index_commit_line')
    assert.ok(dirtyHealthStats.index_commit_line.includes('索引状态 stale'), `health index_commit_line 应带过期提示：${dirtyHealthStats.index_commit_line}`)
    // 恢复 fixture 并重建 → 工作区摘要重新一致，恢复 fresh。
    writeFileSync(join(demoDir, calculatorRel), calculatorSource, 'utf8')
    const reindexedAfterDirty = await reindexWithRetry(client, {})
    assert.equal(reindexedAfterDirty.status, 'succeeded', `恢复后重建应成功：${clip(JSON.stringify(reindexedAfterDirty))}`)
    const recovered = await callTool(client, 'index_status', {}, REQUEST_TIMEOUT_MS, true)
    assert.equal(recovered.state, 'fresh', `恢复并重建后 index_status.state 应为 fresh：${clip(JSON.stringify(recovered))}`)
    assert.equal(recovered.index_worktree_digest, recovered.current_worktree_digest, '重建后建索引摘要与当前摘要应重新一致')
  console.log(`✓ 2.6.x/2.7.0/2.8.0 契约通过：format 引用 exact=${refs.references[0].resolution} basis=${refs.references[0].basis}；compact 提示=${compactRefs.hint_codes.join(',')}；分页 next=${firstPage.next_offset}→${secondPage.next_offset}；死代码候选 ${dead.dead_code.length} 个，AST usage=${dead.summary.usages_indexed}，usage_status=${dead.summary.usage_status}/evidence_complete=${dead.summary.usage_evidence_complete}，未展开不确定项默认统计；framework_usage=${dead.summary.framework_usage_total}，read_write_asymmetry=${dead.summary.read_write_asymmetry_total}，export=${exported.export.bytes}B；audit_config_tree 未绑定键=${audit.summary.unbound_config_keys_total}（返回 ${audit.summary.unbound_config_keys_returned}），audit.pagination.has_more=${audit.pagination.unbound_config_keys.has_more}`)
  console.log(`✓ 2.7.0 工作区观测通过：clean snapshot=${status.index_worktree_digest}；修改后 stale/worktree_changed，indexed=${dirtyStatus.index_worktree_digest} vs current=${dirtyStatus.current_worktree_digest}（脏文件 ${dirtyStatus.current_worktree_dirty_files} 个），health stale_projects=${dirtyHealth.stale_projects}/ready_projects=${dirtyHealth.ready_projects}；重建后恢复 fresh`)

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
  console.log('✓ smoke 全部通过（单项目 + 多项目，真实 JCodeIndex 2.9.0 进程）')
  } catch (error) {
    console.error(`✗ smoke 失败：${error.stack ?? error}`)
    process.exitCode = 1
  } finally {
    rmSync(tempRoot, { recursive: true, force: true })
  }
}

await main()
