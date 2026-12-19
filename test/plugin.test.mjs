import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
  try {
    return fn()
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

function makeCtx({ mcpThrows = false, skillThrows = false } = {}) {
  const state = { loggerName: '', mcp: [], inject: [], skills: [], info: [], warn: [], error: [] }
  const logger = {
    info: (message) => state.info.push(String(message)),
    warn: (message) => state.warn.push(String(message)),
    error: (message) => state.error.push(String(message)),
    debug: () => {},
  }
  const ctx = {
    logger(name) {
      state.loggerName = name
      return logger
    },
    inject(deps, callback) {
      state.inject.push(deps)
      callback({
        skills: {
          register(skill) {
            if (skillThrows) throw new Error('skills boom')
            state.skills.push(skill)
            return () => {}
          },
        },
      })
    },
    mcpManager: {
      register(name, entry) {
        state.mcp.push({ name, entry })
        if (mcpThrows) throw new Error('mcp boom')
        return () => {}
      },
    },
  }
  return { ctx, state }
}

const realJava = findRealJava()
const skipNoJava = realJava ? false : '本机未找到 Java 21+ 可执行文件'

test('apply without any configured project warns, skips MCP and still registers the skill', () => {
  const t = makeTemp()
  try {
    const { ctx, state } = makeCtx()
    withEnv({ DSH_HOME: t.dir, JCODEINDEX_PROJECT_ROOT: undefined }, () => {
      assert.doesNotThrow(() => apply(ctx, {}))
    })
    assert.equal(state.loggerName, 'dsh-jcodeindex')
    assert.deepEqual(state.mcp, [])
    assert.deepEqual(state.inject, [['skills']])
    assert.equal(state.skills.length, 1)
    assert.equal(state.skills[0].name, 'jcodeindex')
    assert.equal(typeof state.skills[0].description, 'string')
    assert.ok(state.skills[0].description.length > 20)
    assert.equal(typeof state.skills[0].content, 'string')
    assert.ok(state.skills[0].content.length > 1000)
    assert.equal('invocation' in state.skills[0], false)
    assert.equal('provider' in state.skills[0], false)
    assert.equal(state.warn.length, 1)
    assert.match(state.warn[0], /尚未配置要索引的 Java 项目/)
    assert.equal(state.info.length, 0)
  } finally {
    t.cleanup()
  }
})

test('apply throws a helpful error when a configured Java executable is missing, after registering the skill', () => {
  const t = makeTemp()
  try {
    const demo = join(t.dir, 'demo')
    mkdirSync(demo)
    const { ctx, state } = makeCtx()
    const jar = join(t.dir, 'fake.jar')
    writeFileSync(jar, 'x')
    withEnv({ DSH_HOME: t.dir, JCODEINDEX_PROJECT_ROOT: undefined }, () => {
      assert.throws(
        () => apply(ctx, { projectRoot: demo, javaPath: join(t.dir, 'no-such-java.exe'), jarPath: jar }),
        /未找到可用的 Java 21\+.*JAVA|未找到可用的 Java 21\+\s+运行时/,
      )
    })
    assert.equal(state.mcp.length, 0)
    assert.equal(state.skills.length, 1)
  } finally {
    t.cleanup()
  }
})

test('apply wraps errors thrown by mcpManager.register and does not continue to register skills', () => {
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
        () => apply(ctx, { projectRoot: demo, jarPath: jar, javaPath: realJava }),
        (error) => {
          assert.match(error.message, /^\[dsh-jcodeindex\] 无法注册 MCP 服务器 "jcodeindex"：mcp boom$/)
          assert.equal(error.cause?.message, 'mcp boom')
          return true
        },
      )
    })
    assert.equal(state.mcp.length, 1)
    assert.equal(state.skills.length, 0)
    assert.equal(state.inject.length, 0)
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
      apply(ctx, { projectRoot: demo, jarPath: jar, javaPath: realJava })
    })
    assert.equal(state.mcp.length, 1)
    const { name, entry } = state.mcp[0]
    assert.equal(name, 'jcodeindex')
    assert.equal('enabled' in entry, false)
    assert.equal(entry.transport, 'stdio')
    assert.equal(entry.command, realJava)
    assert.deepEqual(entry.args, ['-jar', jar, '--project-root', demo])
    assert.equal(entry.cwd, demo)
    assert.deepEqual(entry.env, {})
    assert.equal(entry.toolLoading, 'on-demand')
    assert.equal(entry.startupTimeoutMs, 60_000)
    assert.equal(entry.toolCallTimeoutMs, 600_000)

    assert.equal(state.skills.length, 1)
    assert.equal(state.skills[0].name, 'jcodeindex')
    assert.equal(state.info.length, 1)
    assert.match(state.info[0], /已注册 MCP 服务器 "jcodeindex"/)
    assert.match(state.info[0], /工具加载 on-demand/)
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
      })
    })
    const { entry } = state.mcp[0]
    assert.equal(entry.toolLoading, 'eager')
    assert.equal(entry.startupTimeoutMs, 45_000)
    assert.equal(entry.toolCallTimeoutMs, 120_000)
    assert.deepEqual(entry.env, { INDEXER_THREADS: '2', INDEXER_LOG_LEVEL: 'WARN' })
    assert.match(state.info[0], /工具加载 eager/)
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
      })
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
      assert.doesNotThrow(() => apply(ctx, { projectRoot: demo, jarPath: jar, javaPath: realJava }))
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

test('the bundled jar exists next to the package and is a non-trivial jar', () => {
  assert.match(BUNDLED_JAR, /vendor[\\/]java-code-indexer-2\.1\.1\.jar$/)
  const bytes = readFileSync(BUNDLED_JAR)
  assert.ok(bytes.length > 1_000_000)
  assert.equal(bytes[0], 0x50)
  assert.equal(bytes[1], 0x4b)
})
