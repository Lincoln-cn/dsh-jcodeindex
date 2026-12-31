import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { apply, probeJava, BUNDLED_JAR } from '../lib/index.js'

function makeTemp() {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-jcodeindex-apply-'))
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

/** A real Java 21+ executable for the tests that exercise the happy path. */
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

function withEnv(vars, fn) {
  const saved = {}
  for (const key of Object.keys(vars)) saved[key] = process.env[key]
  for (const [key, value] of Object.entries(vars)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  const restore = () => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
  try {
    const result = fn()
    if (result && typeof result.then === 'function') return result.finally(restore)
    restore()
    return result
  } catch (error) {
    restore()
    throw error
  }
}

function makeCtx({ mcpThrows = false, skillThrows = false } = {}) {
  const state = {
    loggerName: '', mcp: [], inject: [], skills: [], info: [], warn: [], error: [],
    settingsConfigure: [], listeners: new Map(), effectLabels: [], disposers: [], disposed: 0,
  }
  const fiber = { marker: 'jcodeindex-fiber' }
  state.fiber = fiber
  const logger = {
    info: (message) => state.info.push(String(message)),
    warn: (message) => state.warn.push(String(message)),
    error: (message) => state.error.push(String(message)),
    debug: () => {},
  }
  const ctx = {
    fiber,
    logger(name) {
      state.loggerName = name
      return logger
    },
    inject(deps, callback) {
      state.inject.push(deps)
      if (deps.includes('skills')) {
        callback({
          skills: {
            register(skill) {
              if (skillThrows) throw new Error('skills boom')
              // 贴近 DSH 的运行时技能校验：正文与来源缺一不可，否则后续加载失败。
              if (typeof skill.source !== 'string') throw new Error(`loaded skill "${skill.name}" source must be a string`)
              if (typeof skill.content !== 'string') throw new Error(`loaded skill "${skill.name}" content must be a string`)
              state.skills.push(skill)
              return () => {}
            },
          },
        })
      }
      if (deps.includes('settings')) {
        callback({
          effect(fn, label) {
            state.effectLabels.push(label)
            const dispose = fn()
            return typeof dispose === 'function' ? dispose : () => {}
          },
          settings: {
            configure(presentation, owner) {
              state.settingsConfigure.push({ presentation, owner })
              return () => {}
            },
          },
        })
      }
    },
    effect(fn, label) {
      state.effectLabels.push(label)
      const dispose = fn()
      if (typeof dispose === 'function') state.disposers.push({ label, dispose })
      return typeof dispose === 'function' ? dispose : () => {}
    },
    on(event, callback) {
      state.listeners.set(event, callback)
      return () => {
        if (state.listeners.get(event) === callback) state.listeners.delete(event)
      }
    },
    mcpManager: {
      register(name, entry) {
        state.mcp.push({ name, entry })
        if (mcpThrows) throw new Error('mcp boom')
        let active = true
        return () => {
          if (!active) return
          active = false
          state.disposed += 1
        }
      },
    },
  }
  return { ctx, state }
}

const realJava = findRealJava()
const skipNoJava = realJava ? false : '本机未找到 Java 21+ 可执行文件'
// Legacy CLI assertions simulate a core without the 2.2 control plane. Do not
// wait the production grace period for a live MCP process in those tests.
const fastOptions = { controlReadyTimeoutMs: 1 }

test('apply without any configured project warns, skips MCP and still registers the skill', () => {
  const t = makeTemp()
  try {
    const { ctx, state } = makeCtx()
    withEnv({ DSH_HOME: t.dir, JCODEINDEX_PROJECT_ROOT: undefined }, () => {
    assert.doesNotThrow(() => apply(ctx, {}, fastOptions))
    })
    assert.equal(state.loggerName, 'dsh-jcodeindex')
    assert.deepEqual(state.mcp, [])
    assert.deepEqual(state.inject, [['skills'], ['webServer'], ['settings']])
    assert.equal(state.skills.length, 1)
    assert.equal(state.skills[0].name, 'jcodeindex')
    assert.equal(typeof state.skills[0].description, 'string')
    assert.ok(state.skills[0].description.length > 20)
    assert.equal(typeof state.skills[0].content, 'string')
    assert.ok(state.skills[0].content.length > 1000)
    assert.equal(state.skills[0].source, 'runtime')
    assert.equal('invocation' in state.skills[0], false)
    assert.equal('provider' in state.skills[0], false)
    assert.equal(state.settingsConfigure.length, 1)
    assert.deepEqual(state.settingsConfigure[0].presentation, { auto: false })
    assert.equal(state.settingsConfigure[0].owner, state.fiber)
    assert.equal(state.listeners.has('loader/volatile-update'), true)
    assert.equal(state.warn.length, 1)
    assert.match(state.warn[0], /尚未配置要索引的 Java 项目/)
    assert.equal(state.info.length, 0)
  } finally {
    t.cleanup()
  }
})

test('apply stays loaded and warns when a configured Java executable is missing', () => {
  const t = makeTemp()
  try {
    const demo = join(t.dir, 'demo')
    mkdirSync(demo)
    const { ctx, state } = makeCtx()
    const jar = join(t.dir, 'fake.jar')
    writeFileSync(jar, 'x')
    withEnv({ DSH_HOME: t.dir, JCODEINDEX_PROJECT_ROOT: undefined }, () => {
  assert.doesNotThrow(() => apply(ctx, { projectRoot: demo, javaPath: join(t.dir, 'no-such-java.exe'), jarPath: jar }, fastOptions))
    })
    assert.equal(state.mcp.length, 0)
    assert.equal(state.skills.length, 1)
    assert.match(state.warn.at(-1), /MCP 服务器 "jcodeindex" 未启动/)
    assert.match(state.warn.at(-1), /未找到可用的 JCodeIndex 运行时/)
  } finally {
    t.cleanup()
  }
})

test('apply registers the skill before MCP and wraps errors thrown by mcpManager.register', () => {
  if (!realJava) return
  const t = makeTemp()
  try {
    const demo = join(t.dir, 'demo')
    mkdirSync(demo)
    const jar = join(t.dir, 'fake.jar')
    writeFileSync(jar, 'x')
    const { ctx, state } = makeCtx({ mcpThrows: true })
    withEnv({ DSH_HOME: t.dir, JCODEINDEX_PROJECT_ROOT: undefined }, () => {
      assert.throws(
        () => apply(ctx, { projectRoot: demo, jarPath: jar, javaPath: realJava }, fastOptions),
        (error) => {
          assert.match(error.message, /^\[dsh-jcodeindex\] 无法注册 MCP 服务器 "jcodeindex"：mcp boom$/)
          assert.equal(error.cause?.message, 'mcp boom')
          return true
        },
      )
    })
    assert.equal(state.mcp.length, 1)
    assert.equal(state.skills.length, 1)
    assert.deepEqual(state.inject, [['skills'], ['webServer'], ['settings']])
  } finally {
    t.cleanup()
  }
})

test('apply registers a jcodeindex stdio MCP server with defaults and logs the plan', { skip: skipNoJava }, () => {
  const t = makeTemp()
  try {
    const demo = join(t.dir, 'demo')
    mkdirSync(demo)
    const jar = join(t.dir, 'fake.jar')
    writeFileSync(jar, 'x')
    const { ctx, state } = makeCtx()
    withEnv({ DSH_HOME: t.dir, JCODEINDEX_PROJECT_ROOT: undefined }, () => {
      apply(ctx, { projectRoot: demo, jarPath: jar, javaPath: realJava }, fastOptions)
    })
    assert.equal(state.mcp.length, 1)
    const { name, entry } = state.mcp[0]
    assert.equal(name, 'jcodeindex')
    assert.equal('enabled' in entry, false)
    assert.equal(entry.transport, 'stdio')
    assert.equal(entry.command, realJava)
    assert.deepEqual(entry.args, ['-jar', jar, '--project-root', demo])
    assert.equal(entry.cwd, demo)
    assert.deepEqual(entry.env, { JINDEX_TOOL_PROFILE: 'core' })
    assert.equal(entry.toolLoading, 'eager')
    assert.equal(entry.startupTimeoutMs, 60_000)
    assert.equal(entry.toolCallTimeoutMs, 600_000)

    assert.equal(state.skills.length, 1)
    assert.equal(state.skills[0].name, 'jcodeindex')
    assert.equal(state.info.length, 1)
    assert.match(state.info[0], /已注册 MCP 服务器 "jcodeindex"/)
    assert.match(state.info[0], /工具档位 core/)
    assert.match(state.info[0], /工具加载 eager/)
    assert.match(state.info[0], /配置来源 插件配置 projectRoot/)
    assert.match(state.info[0], /Java \d/)
    assert.ok(state.info[0].includes(demo))
    assert.equal(state.warn.length, 0)
  } finally {
    t.cleanup()
  }
})

test('apply forwards explicit engine options and the custom env to the registered entry', { skip: skipNoJava }, () => {
  const t = makeTemp()
  try {
    const demo = join(t.dir, 'demo')
    mkdirSync(demo)
    const jar = join(t.dir, 'fake.jar')
    writeFileSync(jar, 'x')
    const { ctx, state } = makeCtx()
    withEnv({ DSH_HOME: t.dir, JCODEINDEX_PROJECT_ROOT: undefined }, () => {
      apply(ctx, {
        projectRoot: demo,
        jarPath: jar,
        javaPath: realJava,
        toolLoading: 'eager',
        startupTimeoutMs: 45_000,
        toolCallTimeoutMs: 120_000,
        env: { INDEXER_THREADS: '2', INDEXER_LOG_LEVEL: 'WARN' },
      }, fastOptions)
    })
    const { entry } = state.mcp[0]
    assert.equal(entry.toolLoading, 'eager')
    assert.equal(entry.startupTimeoutMs, 45_000)
    assert.equal(entry.toolCallTimeoutMs, 120_000)
    assert.deepEqual(entry.env, { INDEXER_THREADS: '2', INDEXER_LOG_LEVEL: 'WARN', JINDEX_TOOL_PROFILE: 'core' })
    assert.match(state.info[0], /工具加载 eager/)
    assert.match(state.info[0], /工具档位 core/)
  } finally {
    t.cleanup()
  }
})

test('apply supports the full profile with on-demand loading while keeping an explicit on-demand override', { skip: skipNoJava }, () => {
  const t = makeTemp()
  try {
    const demo = join(t.dir, 'demo')
    mkdirSync(demo)
    const jar = join(t.dir, 'fake.jar')
    writeFileSync(jar, 'x')
    const { ctx, state } = makeCtx()
    withEnv({ DSH_HOME: t.dir, JCODEINDEX_PROJECT_ROOT: undefined }, () => {
      apply(ctx, { projectRoot: demo, jarPath: jar, javaPath: realJava, toolProfile: 'full', env: { JINDEX_TOOL_PROFILE: 'core', INDEXER_THREADS: '3' } }, fastOptions)
    })
    const { entry } = state.mcp[0]
    // full: on-demand 默认；显式 env 同名项被插件注入的档位覆盖（env 优先于 config.yaml）。
    assert.equal(entry.toolLoading, 'on-demand')
    assert.deepEqual(entry.env, { INDEXER_THREADS: '3', JINDEX_TOOL_PROFILE: 'full' })
    assert.match(state.info[0], /工具档位 full/)
    assert.match(state.info[0], /工具加载 on-demand/)
  } finally {
    t.cleanup()
  }
})

test('apply in projects mode writes the workspace YAML under DSH_HOME and registers the workspace', { skip: skipNoJava }, () => {
  const t = makeTemp()
  try {
    const home = join(t.dir, 'home')
    mkdirSync(home)
    const alpha = join(t.dir, 'alpha')
    const beta = join(t.dir, 'beta')
    mkdirSync(alpha)
    mkdirSync(beta)
    const jar = join(t.dir, 'fake.jar')
    writeFileSync(jar, 'x')
    const { ctx, state } = makeCtx()
    withEnv({ DSH_HOME: home, JCODEINDEX_PROJECT_ROOT: undefined }, () => {
      apply(ctx, {
        projects: [{ name: 'alpha', root: alpha }, { name: 'beta', root: beta }],
        jarPath: jar,
        javaPath: realJava,
      }, fastOptions)
    })
    assert.equal(state.mcp.length, 1)
    const { entry } = state.mcp[0]
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([['alpha', alpha], ['beta', beta]]))
      .digest('hex')
      .slice(0, 16)
    const workspace = join(home, 'jcodeindex', 'workspaces', `projects-${fingerprint}`)
    assert.equal(entry.cwd, workspace)
    assert.deepEqual(entry.args, ['-jar', jar, '--project-root', workspace])
    const yaml = readFileSync(join(workspace, '.jindexer', 'config.yaml'), 'utf8')
    assert.match(yaml, /^projects:$/m)
    assert.ok(yaml.includes('  - name: "alpha"'))
    assert.ok(yaml.includes('  - name: "beta"'))
    assert.ok(yaml.includes(`    root: ${JSON.stringify(alpha)}`))
    assert.match(state.info[0], /多项目 2 个/)
    assert.ok(state.info[0].includes(workspace))
    assert.equal(state.warn.length, 0)
  } finally {
    t.cleanup()
  }
})

test('a failing scope.skills.register only logs a warning and does not break MCP registration', { skip: skipNoJava }, () => {
  const t = makeTemp()
  try {
    const demo = join(t.dir, 'demo')
    mkdirSync(demo)
    const jar = join(t.dir, 'fake.jar')
    writeFileSync(jar, 'x')
    const { ctx, state } = makeCtx({ skillThrows: true })
    withEnv({ DSH_HOME: t.dir, JCODEINDEX_PROJECT_ROOT: undefined }, () => {
    assert.doesNotThrow(() => apply(ctx, { projectRoot: demo, jarPath: jar, javaPath: realJava }, fastOptions))
    })
    assert.equal(state.mcp.length, 1)
    assert.equal(state.skills.length, 0)
    assert.equal(state.warn.length, 1)
    assert.match(state.warn[0], /注册内置技能 "jcodeindex" 失败：skills boom/)
    assert.equal(state.info.length, 1)
  } finally {
    t.cleanup()
  }
})

test('volatile config updates hot-swap the MCP registration and invalid values withdraw it safely', { skip: skipNoJava }, async () => {
  const t = makeTemp()
  try {
    const demoA = join(t.dir, 'demo-a')
    const demoB = join(t.dir, 'demo-b')
    mkdirSync(demoA)
    mkdirSync(demoB)
    const jar = join(t.dir, 'fake.jar')
    writeFileSync(jar, 'x')
    const { ctx, state } = makeCtx()
    const spawnCalls = []
    const spawn = (command, args, options) => {
      const child = new EventEmitter()
      child.stdout = new EventEmitter()
      child.stderr = new EventEmitter()
      child.pid = 59_000 + spawnCalls.length
      spawnCalls.push({ command, args, options, child })
      return child
    }
    const current = {
      projectRoot: demoA,
      projects: [],
      javaPath: realJava,
      jarPath: jar,
      toolProfile: 'core',
      toolLoading: 'on-demand',
      startupTimeoutMs: 60_000,
      toolCallTimeoutMs: 600_000,
      env: {},
    }
    // Cordis Volatile refs are stable objects whose get() reflects committed updates.
    const refs = Object.fromEntries(Object.keys(current).map((key) => [key, { get: () => current[key] }]))
    const emit = () => state.listeners.get('loader/volatile-update')([['projectRoot']])
    // 3.4.1 控制面桩：自动路径只走 /v1/refresh，显式强制重建不应出现。
    const refreshCalls = []
    const reindexCalls = []
    const coreClient = {
      overview: async () => ({
        version: '3.4.1',
        default_project: 'demo-a',
        mode: 'single',
        projects: [{ name: 'demo-a', root: demoA, state: 'fresh', head_commit: 'abc12345' }],
      }),
      refresh: async (_dataDir, options = {}) => {
        refreshCalls.push({ ...options })
        return { status: 'fresh', decision: 'noop', message: '索引已是最新' }
      },
      reindex: async () => {
        reindexCalls.push(1)
        return { job: { job_id: 'must-not-be-used', state: 'running' } }
      },
    }

    const flush = () => new Promise((resolve) => setTimeout(resolve, 15))
    await withEnv({ DSH_HOME: t.dir, JCODEINDEX_PROJECT_ROOT: undefined }, async () => {
      apply(ctx, refs, { spawn, coreClient, ...fastOptions })
      await flush()
      assert.equal(state.mcp.length, 1)
      assert.equal(state.disposed, 0)
      assert.equal(state.mcp[0].entry.cwd, demoA)
      assert.equal(spawnCalls.length, 0, '初始已配置的项目作为基线，不在启动时自动重跑索引')

      // A launch-relevant volatile change commits into the refs; the old server is disposed before the new one is registered.
      current.projectRoot = demoB
      assert.doesNotThrow(emit)
      await flush()
      assert.equal(state.mcp.length, 2)
      assert.equal(state.disposed, 1)
      assert.equal(state.mcp[1].entry.cwd, demoB)
      assert.deepEqual(state.mcp[1].entry.args, ['-jar', jar, '--project-root', demoB])
      assert.equal(spawnCalls.length, 0, '手动保存切换到新的项目根目录后不再自起 CLI 后台索引')
      assert.equal(refreshCalls.length, 1, '新增根目录只向核心申请一次策略刷新')
      assert.deepEqual(refreshCalls[0], {}, '单项目模式不携带 project 字段')
      assert.equal(reindexCalls.length, 0, '自动路径绝不调用强制全量 /v1/reindex')
      assert.equal(state.info.some((line) => /自动刷新 .*未排队：核心裁决 fresh/.test(line)), true)
      assert.equal(state.skills.length, 1, 'skill must not be registered again on config updates')
      assert.equal(state.settingsConfigure.length, 1, 'settings presentation configured once')
      assert.ok(state.warn.every((line) => /控制面不可用|启动初始化跳过/.test(line)), 'only explicit legacy CLI fallback warnings are expected')

      // The same launch plan does not restart the server.
      emit()
      await flush()
      assert.equal(state.mcp.length, 2)
      assert.equal(state.disposed, 1)

      // Engine budgets and env also hot-swap.
      current.toolLoading = 'eager'
      current.env = { INDEXER_THREADS: '2' }
      emit()
      await flush()
      assert.equal(state.mcp.length, 3)
      assert.equal(state.disposed, 2)
      assert.equal(state.mcp[2].entry.toolLoading, 'eager')
      assert.deepEqual(state.mcp[2].entry.env, { INDEXER_THREADS: '2', JINDEX_TOOL_PROFILE: 'core' })
      assert.equal(spawnCalls.length, 0)
      assert.equal(refreshCalls.length, 1, '仅修改工具预算或环境变量不会重复申请刷新')

      // Clearing the project withdraws the server but keeps the skill and plugin active.
      current.projectRoot = ''
      assert.doesNotThrow(emit)
      await flush()
      assert.equal(state.mcp.length, 3)
      assert.equal(state.disposed, 3)
      assert.match(state.warn.at(-1), /尚未配置要索引的 Java 项目/)
      assert.equal(state.skills.length, 1)

      // A bad path reports a warning instead of throwing out of the settings update.
      current.toolLoading = 'on-demand'
      current.env = {}
      emit()
      await flush()
      assert.equal(state.mcp.length, 3, 'still unconfigured, so no new server')
      assert.equal(state.disposed, 3)
      current.projectRoot = demoA
      emit()
      await flush()
      assert.equal(state.mcp.length, 4)
      assert.equal(state.disposed, 3)
      assert.equal(state.mcp[3].entry.toolLoading, 'on-demand')
      assert.deepEqual(state.mcp[3].entry.env, { JINDEX_TOOL_PROFILE: 'core' })
      assert.equal(spawnCalls.length, 0)
      assert.equal(refreshCalls.length, 2, '重新加入曾经移除的项目会再次申请核心策略刷新')
      assert.equal(reindexCalls.length, 0)
      current.javaPath = join(t.dir, 'missing-java.exe')
      assert.doesNotThrow(emit)
      await flush()
      assert.equal(state.disposed, 4)
      assert.equal(state.mcp.length, 4)
      assert.match(state.warn.at(-1), /MCP 服务器 "jcodeindex" 未启动：.*未找到可用的 JCodeIndex 运行时.*未找到可用的 Java 21\+/)

      // Fixing the value in place starts a fresh server without an app reload.
      current.javaPath = realJava
      emit()
      await flush()
      assert.equal(state.mcp.length, 5)
      assert.equal(state.mcp[4].entry.cwd, demoA)
      assert.equal(spawnCalls.length, 0)
      assert.equal(refreshCalls.length, 2, '仅切换到另一个已打开且已见根目录的运行时不会重复申请刷新')
    })
    assert.ok(state.effectLabels.includes('dsh-jcodeindex: settings form'))
    assert.ok(state.effectLabels.includes('dsh-jcodeindex: volatile config listener'))
  } finally {
    t.cleanup()
  }
})

test('watchdog re-registers the MCP server after the core control plane dies (B1)', { skip: skipNoJava }, async () => {
  const t = makeTemp()
  try {
    const demo = join(t.dir, 'demo')
    mkdirSync(demo)
    const jar = join(t.dir, 'fake.jar')
    writeFileSync(jar, 'x')
    const { ctx, state } = makeCtx()
    const current = {
      projectRoot: demo, projects: [], javaPath: realJava, jarPath: jar,
      toolProfile: 'core', toolLoading: 'on-demand', env: {},
    }
    const refs = Object.fromEntries(Object.keys(current).map((key) => [key, { get: () => current[key] }]))
    const probes = []
    const coreClient = {
      health: (dataDir) => new Promise((resolve, reject) => { probes.push({ dataDir, resolve, reject }) }),
      overview: async () => ({
        version: '3.9.1', default_project: 'demo', mode: 'single',
        projects: [{ name: 'demo', root: demo, state: 'fresh', head_commit: 'abc12345' }],
      }),
      refresh: async () => ({ status: 'fresh', decision: 'noop', message: '索引已是最新' }),
      reindex: async () => ({ job: { job_id: 'must-not-be-used', state: 'running' } }),
    }
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    const nextProbe = async () => {
      const deadline = Date.now() + 3000
      while (probes.length === 0) {
        if (Date.now() > deadline) throw new Error('watchdog 未按预期探测 /v1/health')
        await sleep(3)
      }
      return probes.shift()
    }
    const settle = async (predicate) => {
      const deadline = Date.now() + 3000
      while (!predicate()) {
        if (Date.now() > deadline) throw new Error('等待看门狗处理超时')
        await sleep(3)
      }
    }
    const codeError = (code) => Object.assign(new Error(code), { code })
    const controlDir = join(demo, '.jindexer')
    const controlFile = join(controlDir, 'control.json')
    const writeControl = (pid) => writeFileSync(controlFile, JSON.stringify({
      service: 'jcodeindex-control', protocol_version: 1, version: '3.9.1', host: '127.0.0.1',
      port: 52133, pid, token: 'tok', started_at: new Date().toISOString(), started_at_ms: Date.now(),
    }))

    await withEnv({ DSH_HOME: t.dir, JCODEINDEX_PROJECT_ROOT: undefined }, async () => {
      apply(ctx, refs, { coreClient, watchdogMs: 5, watchdogFailures: 2, ...fastOptions })
      // 健康的控制面：探针带正确的 dataDir，成功则保持现有注册。
      const healthy = await nextProbe()
      assert.equal(healthy.dataDir, controlDir)
      healthy.resolve({ ok: true })
      await sleep(12)
      assert.equal(state.mcp.length, 1)
      assert.equal(state.disposed, 0)

      // 503/超时等“忙”错误不算死亡：连续三次也不重启。
      for (let i = 0; i < 3; i++) {
        const probe = await nextProbe()
        probe.reject(codeError(i === 0 ? 'CONTROL_OVERLOADED' : 'CONTROL_TIMEOUT'))
        await sleep(3)
        assert.equal(state.mcp.length, 1, '核心忙碌/超时不会触发重启')
        assert.equal(state.disposed, 0)
      }

      // 陈旧的 control.json 指向已退出的 pid。
      const exited = spawnSync(process.execPath, ['-e', 'process.exit(0)'])
      mkdirSync(controlDir, { recursive: true })
      writeControl(exited.pid)

      // 第一次“控制面不可达”只计失败，不重启也不删文件。
      const deadOne = await nextProbe()
      deadOne.reject(codeError('CONTROL_UNREACHABLE'))
      await sleep(3)
      assert.equal(state.mcp.length, 1)
      assert.equal(state.disposed, 0)
      assert.equal(existsSync(controlFile), true, '单次探测失败不应清理控制文件')

      // 连续第二次失败：清理陈旧控制文件、注销旧注册并重新注册（宿主会重新 spawn 核心）。
      const deadTwo = await nextProbe()
      deadTwo.reject(codeError('CONTROL_UNREACHABLE'))
      await settle(() => state.mcp.length === 2)
      assert.equal(state.disposed, 1)
      assert.equal(state.mcp[1].entry.cwd, demo)
      assert.equal(existsSync(controlFile), false, 'pid 已死的 control.json 应被清理')
      assert.equal(state.warn.some((line) => /控制面失联（CONTROL_UNREACHABLE，已清理陈旧控制文件）/.test(line)), true, JSON.stringify(state.warn))

      // 控制文件指向存活进程时：仍可重新注册，但绝不删除控制文件。
      writeControl(process.pid)
      for (let i = 0; i < 2; i++) {
        const probe = await nextProbe()
        probe.reject(codeError('CONTROL_UNAVAILABLE'))
        await sleep(3)
      }
      await settle(() => state.mcp.length === 3)
      assert.equal(state.disposed, 2)
      assert.equal(existsSync(controlFile), true, '存活进程的控制文件必须保留')

      // 重注册后恢复正常：连续成功不再重启。
      for (let i = 0; i < 3; i++) {
        const probe = await nextProbe()
        probe.resolve({ ok: true })
        await sleep(3)
      }
      assert.equal(state.mcp.length, 3)

      // 插件释放后 watchdog 停止探测。
      const runtime = state.disposers.find((entry) => entry.label === 'dsh-jcodeindex: runtime recovery')
      assert.ok(runtime, '应注册 runtime recovery 释放钩子')
      runtime.dispose()
      await sleep(10)
      for (const pending of probes.splice(0)) pending.resolve({ ok: true })
      await sleep(15)
      assert.equal(probes.length, 0, '释放后不应再探测控制面')
      assert.equal(state.mcp.length, 3)
      assert.equal(state.disposed, 2)
    })
  } finally {
    t.cleanup()
  }
})

test('the bundled jar exists next to the package and is a non-trivial jar', () => {
  assert.match(BUNDLED_JAR, /vendor[\\/]java-code-indexer-3\.9\.1\.jar$/)
  const bytes = readFileSync(BUNDLED_JAR)
  assert.ok(bytes.length > 1_000_000)
  assert.equal(bytes[0], 0x50)
  assert.equal(bytes[1], 0x4b)
})
