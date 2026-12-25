import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import {
  Config,
  MissingProjectConfigError,
  normalizeConfig,
  parseJavaVersion,
  parseSkillMarkdown,
  readBundledSkill,
  renderWorkspaceConfig,
  resolveJava,
  resolveLaunchEnv,
  resolveLaunchPlan,
} from '../lib/index.js'

const OK21 = { ok: true, version: '21.0.7', major: 21, reason: '' }
const probe21 = () => OK21

function makeTemp() {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-jcodeindex-test-'))
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

function fakeJar(dir) {
  const jar = join(dir, 'fake-indexer.jar')
  writeFileSync(jar, 'not really a jar')
  return jar
}

function dirs(base, names) {
  const out = {}
  for (const name of names) {
    const path = join(base, name)
    mkdirSync(path, { recursive: true })
    out[name] = path
  }
  return out
}

test('normalizeConfig fills defaults and trims strings', () => {
  assert.deepEqual(normalizeConfig({}), {
    projectRoot: '',
    projects: [],
    javaPath: '',
    nativePath: '',
    runtimeMode: 'auto',
    jarPath: '',
    toolProfile: 'core',
    toolLoading: 'eager',
    startupTimeoutMs: 60000,
    toolCallTimeoutMs: 600000,
    autoIndex: true,
    proactiveHints: true,
    promptGuidance: true,
    reportsDir: '.jindexer/reports',
    hintCooldownTurns: 3,
    hintAdaptiveCooldown: true,
    hintCooldownStep: 1,
    hintMaxCooldownTurns: 0,
    metricsEnabled: true,
    env: {},
  })
  const cfg = normalizeConfig({
    projectRoot: '  D:/work/demo  ',
    javaPath: ' D:/jdk21/bin/java.exe ',
    jarPath: ' D:/x/indexer.jar ',
    toolLoading: 'eager',
    startupTimeoutMs: 1234,
    toolCallTimeoutMs: 4567,
    reportsDir: '  reports/audit  ',
    hintCooldownTurns: 5,
    hintAdaptiveCooldown: false,
    hintCooldownStep: 2,
    hintMaxCooldownTurns: 8,
    env: { A: '1' },
  })
  assert.equal(cfg.projectRoot, 'D:/work/demo')
  assert.equal(cfg.javaPath, 'D:/jdk21/bin/java.exe')
  assert.equal(cfg.jarPath, 'D:/x/indexer.jar')
  assert.equal(cfg.toolLoading, 'eager')
  assert.equal(cfg.toolProfile, 'core')
  assert.equal(cfg.startupTimeoutMs, 1234)
  assert.equal(cfg.toolCallTimeoutMs, 4567)
  assert.equal(cfg.autoIndex, true)
  assert.equal(cfg.proactiveHints, true)
  assert.equal(cfg.promptGuidance, true)
  assert.equal(cfg.reportsDir, 'reports/audit')
  assert.equal(cfg.hintCooldownTurns, 5)
  assert.equal(cfg.hintAdaptiveCooldown, false)
  assert.equal(cfg.hintCooldownStep, 2)
  assert.equal(cfg.hintMaxCooldownTurns, 8)
  assert.deepEqual(cfg.env, { A: '1' })
})

test('normalizeConfig tolerates null / arrays as empty and copies projects and env', () => {
  assert.equal(normalizeConfig(null).toolProfile, 'core')
  assert.equal(normalizeConfig(null).toolLoading, 'eager')
  assert.equal(normalizeConfig([]).projectRoot, '')
  const raw = { projects: [{ name: ' a ', root: ' D:/a ' }], env: { X: 'y' } }
  const cfg = normalizeConfig(raw)
  assert.deepEqual(cfg.projects, [{ name: 'a', root: 'D:/a' }])
  raw.env.X = 'changed'
  assert.equal(cfg.env.X, 'y')
})

test('normalizeConfig rejects invalid toolLoading, timeouts and env', () => {
  assert.throws(() => normalizeConfig({ toolLoading: 'lazy' }), /toolLoading/)
  assert.throws(() => normalizeConfig({ toolProfile: 'minimal' }), /toolProfile/)
  assert.throws(() => normalizeConfig({ startupTimeoutMs: 999 }), /startupTimeoutMs/)
  assert.throws(() => normalizeConfig({ startupTimeoutMs: 300001 }), /startupTimeoutMs/)
  assert.throws(() => normalizeConfig({ startupTimeoutMs: '60000' }), /startupTimeoutMs/)
  assert.throws(() => normalizeConfig({ toolCallTimeoutMs: 999 }), /toolCallTimeoutMs/)
  assert.throws(() => normalizeConfig({ toolCallTimeoutMs: 3600001 }), /toolCallTimeoutMs/)
  assert.throws(() => normalizeConfig({ env: { A: 1 } }), /env\.A/)
  assert.throws(() => normalizeConfig({ env: ['A=1'] }), /env 必须是/)
  assert.throws(() => normalizeConfig({ env: null }), /env 必须是/)
  assert.throws(() => normalizeConfig({ runtimeMode: 'graal' }), /runtimeMode/)
  assert.throws(() => normalizeConfig({ autoIndex: 'yes' }), /autoIndex/)
  assert.throws(() => normalizeConfig({ proactiveHints: 1 }), /proactiveHints/)
  assert.throws(() => normalizeConfig({ promptGuidance: 0 }), /promptGuidance/)
  assert.throws(() => normalizeConfig({ reportsDir: '   ' }), /reportsDir/)
  assert.throws(() => normalizeConfig({ reportsDir: 42 }), /reportsDir/)
  assert.throws(() => normalizeConfig({ hintCooldownTurns: 0 }), /hintCooldownTurns/)
  assert.throws(() => normalizeConfig({ hintCooldownTurns: 51 }), /hintCooldownTurns/)
  assert.throws(() => normalizeConfig({ hintCooldownTurns: 2.5 }), /hintCooldownTurns/)
  assert.throws(() => normalizeConfig({ hintAdaptiveCooldown: 'yes' }), /hintAdaptiveCooldown/)
  assert.throws(() => normalizeConfig({ hintCooldownStep: -1 }), /hintCooldownStep/)
  assert.throws(() => normalizeConfig({ hintCooldownStep: 11 }), /hintCooldownStep/)
  assert.throws(() => normalizeConfig({ hintCooldownStep: 1.5 }), /hintCooldownStep/)
  assert.throws(() => normalizeConfig({ hintMaxCooldownTurns: -1 }), /hintMaxCooldownTurns/)
  assert.throws(() => normalizeConfig({ hintMaxCooldownTurns: 201 }), /hintMaxCooldownTurns/)
  assert.throws(() => normalizeConfig({ hintMaxCooldownTurns: 2.5 }), /hintMaxCooldownTurns/)
  assert.equal(normalizeConfig({ metricsEnabled: false }).metricsEnabled, false)
  assert.throws(() => normalizeConfig({ metricsEnabled: 1 }), /metricsEnabled/)
  assert.deepEqual(
    [
      normalizeConfig({ autoIndex: false, proactiveHints: false, promptGuidance: false, hintCooldownTurns: 12 }).autoIndex,
      normalizeConfig({ autoIndex: false, proactiveHints: false, promptGuidance: false, hintCooldownTurns: 12 }).proactiveHints,
      normalizeConfig({ autoIndex: false, proactiveHints: false, promptGuidance: false, hintCooldownTurns: 12 }).promptGuidance,
      normalizeConfig({ autoIndex: false, proactiveHints: false, promptGuidance: false, hintCooldownTurns: 12 }).hintCooldownTurns,
    ],
    [false, false, false, 12],
  )
  assert.deepEqual(
    { mode: normalizeConfig({ runtimeMode: 'native' }).runtimeMode, path: normalizeConfig({ nativePath: ' D:/bin/jindexer.exe ' }).nativePath },
    { mode: 'native', path: 'D:/bin/jindexer.exe' },
  )
})

test('normalizeConfig rejects malformed projects', () => {
  assert.throws(() => normalizeConfig({ projects: 'x' }), /projects 必须是/)
  assert.throws(() => normalizeConfig({ projects: ['x'] }), /projects\[0\]/)
  assert.throws(() => normalizeConfig({ projects: [{ name: '', root: 'D:/a' }] }), /projects\[0\]\.name/)
  assert.throws(() => normalizeConfig({ projects: [{ name: 'a', root: '  ' }] }), /projects\[0\]\.root/)
  assert.throws(
    () => normalizeConfig({ projects: [{ name: 'a', root: 'D:/a' }, { name: ' a ', root: 'D:/b' }] }),
    /重复的项目名/,
  )
  assert.equal(normalizeConfig({ projects: [{ name: 'a', root: 'D:/a' }, { name: 'b', root: 'D:/a' }] }).projects.length, 2)
})

test('Config schema resolves defaults and validates', { skip: Config === undefined ? 'schemastery unavailable' : false }, () => {
  const resolved = Config({})
  const value = (field) => (field !== null && field !== undefined && typeof field.get === 'function' ? field.get() : field)
  assert.equal(value(resolved.toolProfile), 'core')
  // toolLoading 的默认值取决于档位，由 normalizeConfig 推导（core→eager，full→on-demand）。
  assert.equal(value(resolved.toolLoading), undefined)
  assert.equal(normalizeConfig(resolved).toolLoading, 'eager')
  assert.deepEqual(value(resolved.projects), [])
  assert.deepEqual(value(resolved.env), {})
  assert.equal(value(resolved.startupTimeoutMs), 60000)
  assert.equal(value(resolved.toolCallTimeoutMs), 600000)
  assert.equal(value(resolved.projectRoot), '')
  assert.equal(value(resolved.runtimeMode), 'auto')
  assert.equal(value(resolved.nativePath), '')
  assert.throws(() => Config({ toolLoading: 'lazy' }))
  assert.throws(() => Config({ toolProfile: 'minimal' }))
  const custom = Config({ projects: [{ name: 'a', root: 'D:/a' }], env: { INDEXER_THREADS: '2' } })
  assert.deepEqual(value(custom.projects), [{ name: 'a', root: 'D:/a' }])
  assert.deepEqual(value(custom.env), { INDEXER_THREADS: '2' })
  // DSH's settings service only serves a row whose schema has volatile fields.
  for (const key of ['projectRoot', 'projects', 'javaPath', 'nativePath', 'runtimeMode', 'jarPath', 'toolProfile', 'toolLoading', 'startupTimeoutMs', 'toolCallTimeoutMs', 'autoIndex', 'proactiveHints', 'promptGuidance', 'reportsDir', 'hintCooldownTurns', 'hintAdaptiveCooldown', 'hintCooldownStep', 'hintMaxCooldownTurns', 'env']) {
    assert.equal(Config.dict[key].meta.volatile, true, `${key} must be volatile`)
    assert.equal(typeof resolved[key].get, 'function', `${key} must resolve to a readable volatile ref`)
  }
})

test('normalizeConfig reads volatile Cordis Refs through get()', () => {
  const ref = (value) => ({ get: () => value })
  const cfg = normalizeConfig({
    projectRoot: ref('  D:/demo  '),
    projects: ref([{ name: 'alpha', root: 'D:/alpha' }]),
    javaPath: ref('D:/jdk-21/bin/java.exe'),
    nativePath: ref('D:/native/jindexer.exe'),
    runtimeMode: ref('java'),
    jarPath: ref(''),
    toolProfile: ref('full'),
    toolLoading: ref('on-demand'),
    startupTimeoutMs: ref(45_000),
    toolCallTimeoutMs: ref(120_000),
    autoIndex: ref(false),
    proactiveHints: ref(false),
    promptGuidance: ref(false),
    reportsDir: ref('reports/out'),
    hintCooldownTurns: ref(7),
    hintAdaptiveCooldown: ref(false),
    hintCooldownStep: ref(2),
    hintMaxCooldownTurns: ref(9),
    metricsEnabled: ref(false),
    env: ref({ INDEXER_THREADS: '4' }),
  })
  assert.deepEqual(cfg, {
    projectRoot: 'D:/demo',
    projects: [{ name: 'alpha', root: 'D:/alpha' }],
    javaPath: 'D:/jdk-21/bin/java.exe',
    nativePath: 'D:/native/jindexer.exe',
    runtimeMode: 'java',
    jarPath: '',
    toolProfile: 'full',
    toolLoading: 'on-demand',
    startupTimeoutMs: 45_000,
    toolCallTimeoutMs: 120_000,
    autoIndex: false,
    proactiveHints: false,
    promptGuidance: false,
    reportsDir: 'reports/out',
    hintCooldownTurns: 7,
    hintAdaptiveCooldown: false,
    hintCooldownStep: 2,
    hintMaxCooldownTurns: 9,
    metricsEnabled: false,
    env: { INDEXER_THREADS: '4' },
  })
})

test('toolProfile defaults to core/eager, full defaults to on-demand, explicit values win, env is injected', () => {
  // full 档默认按需加载；显式指定的旧值保持原样（迁移：缺省才用新默认）。
  assert.deepEqual(
    [normalizeConfig({ toolProfile: 'full' }).toolProfile, normalizeConfig({ toolProfile: 'full' }).toolLoading],
    ['full', 'on-demand'],
  )
  assert.equal(normalizeConfig({ toolProfile: 'full', toolLoading: 'eager' }).toolLoading, 'eager')
  assert.equal(normalizeConfig({ toolLoading: 'on-demand' }).toolLoading, 'on-demand')
  assert.equal(normalizeConfig({ toolLoading: 'on-demand' }).toolProfile, 'core')
  assert.equal(normalizeConfig({ toolProfile: 'full' }).toolProfile, 'full')
  // 启动环境显式注入档位，覆盖用户 env 里的同名项；其它用户 env 原样保留。
  assert.deepEqual(resolveLaunchEnv(normalizeConfig({})), { JINDEX_TOOL_PROFILE: 'core' })
  assert.deepEqual(
    resolveLaunchEnv(normalizeConfig({ toolProfile: 'full', env: { JINDEX_TOOL_PROFILE: 'core', INDEXER_THREADS: '2' } })),
    { INDEXER_THREADS: '2', JINDEX_TOOL_PROFILE: 'full' },
  )
  assert.deepEqual(resolveLaunchEnv({ toolProfile: 'core', env: { INDEXER_THREADS: '2' } }), { INDEXER_THREADS: '2', JINDEX_TOOL_PROFILE: 'core' })
  // 真实启动计划：env 用注入后的档位；args 不追加 CLI 参数（核心无 --tool-profile）。
  const t = makeTemp()
  try {
    const jarPath = fakeJar(t.dir)
    dirs(t.dir, ['demo', 'home'])
    const plan = resolveLaunchPlan(
      { projectRoot: 'demo', jarPath, javaPath: 'fakejava', env: { INDEXER_THREADS: '2' } },
      { cwd: t.dir, env: { DSH_HOME: join(t.dir, 'home') }, platform: 'win32', probe: probe21, homeDir: join(t.dir, 'home') },
    )
    assert.deepEqual(plan.env, { INDEXER_THREADS: '2', JINDEX_TOOL_PROFILE: 'core' })
    assert.equal(plan.args.includes('--tool-profile'), false)
    assert.equal(plan.args.includes('--tool_profile'), false)
  } finally {
    t.cleanup()
  }
})

test('parseJavaVersion understands modern and legacy version strings', () => {
  assert.deepEqual(parseJavaVersion('openjdk version "21.0.7" 2025-04-15 LTS'), { version: '21.0.7', major: 21 })
  assert.deepEqual(parseJavaVersion('java version "17.0.16" 2025-07-15 LTS'), { version: '17.0.16', major: 17 })
  assert.deepEqual(parseJavaVersion('java version "1.8.0_401"'), { version: '1.8.0_401', major: 8 })
  assert.deepEqual(parseJavaVersion('openjdk version "24-ea"'), { version: '24-ea', major: 24 })
  assert.equal(Number.isNaN(parseJavaVersion('garbage').major), true)
  assert.equal(parseJavaVersion(null).version, '')
})

test('resolveJava prefers explicit javaPath and rejects old explicit versions', () => {
  const probed = []
  const probe = (cmd) => {
    probed.push(cmd)
    return cmd === 'old' ? { ok: true, version: '17.0.1', major: 17, reason: '' } : OK21
  }
  const found = resolveJava(
    { javaPath: 'new' },
    { env: { JCODEINDEX_JAVA: 'envjava', JAVA_HOME: 'home' }, platform: 'win32', probe },
  )
  assert.deepEqual(found, { javaPath: 'new', version: '21.0.7', major: 21, source: 'javaPath' })
  assert.deepEqual(probed, ['new'])

  assert.throws(
    () => resolveJava({ javaPath: 'old' }, { env: {}, platform: 'win32', probe }),
    /17\.0\.1.*低于要求的 21/,
  )
})

test('resolveJava order: JCODEINDEX_JAVA, then JAVA_HOME and PATH skipping old versions', () => {
  const probe = (cmd) => {
    if (cmd === 'envjava') return OK21
    if (String(cmd).includes('home')) return { ok: true, version: '17.0.9', major: 17, reason: '' }
    if (cmd === 'java') return OK21
    return { ok: false, version: '', major: NaN, reason: '找不到可执行文件' }
  }
  const viaEnv = resolveJava({}, { env: { JCODEINDEX_JAVA: 'envjava', JAVA_HOME: 'home' }, platform: 'win32', probe })
  assert.equal(viaEnv.source, 'JCODEINDEX_JAVA')
  assert.equal(viaEnv.javaPath, 'envjava')

  const viaPath = resolveJava({}, { env: { JAVA_HOME: 'home' }, platform: 'win32', probe })
  assert.equal(viaPath.source, 'PATH')
  assert.equal(viaPath.javaPath, 'java')

  assert.throws(
    () => resolveJava({}, { env: { JCODEINDEX_JAVA: 'missing' }, platform: 'win32', probe }),
    /未找到可用的 Java 21\+.*JCODEINDEX_JAVA → missing/,
  )
  assert.throws(
    () => resolveJava({}, { env: { JAVA_HOME: 'home' }, platform: 'win32', probe: (cmd) => (String(cmd).includes('home') ? { ok: true, version: '17.0.9', major: 17, reason: '' } : { ok: false, version: '', major: NaN, reason: '找不到可执行文件' }) }),
    /JAVA_HOME.*低于要求的 21.*PATH → java：找不到可执行文件/,
  )
})

test('resolveLaunchPlan single project builds java -jar args and roots paths at cwd', () => {
  const t = makeTemp()
  try {
    const jarPath = fakeJar(t.dir)
    dirs(t.dir, ['demo'])
    const plan = resolveLaunchPlan(
      { projectRoot: 'demo', jarPath, javaPath: 'D:/fake/bin/java.exe' },
      { cwd: t.dir, env: {}, platform: 'win32', probe: probe21, homeDir: join(t.dir, 'home') },
    )
    const root = resolve(t.dir, 'demo')
    assert.equal(plan.mode, 'single')
    assert.equal(plan.root, root)
    assert.equal(plan.projectName, 'demo')
    assert.equal(plan.javaPath, 'D:/fake/bin/java.exe')
    assert.equal(plan.javaVersion, '21.0.7')
    assert.equal(plan.javaSource, 'javaPath')
    assert.equal(plan.jarPath, jarPath)
  assert.deepEqual(plan.args, ['-jar', jarPath, '--project-root', root])
    assert.equal(plan.cwd, root)
    assert.match(plan.origin, /projectRoot/)
  } finally {
    t.cleanup()
  }
})

test('resolveLaunchPlan projects override projectRoot and generate a multi-project workspace', () => {
  const t = makeTemp()
  try {
    const jarPath = fakeJar(t.dir)
    const d = dirs(t.dir, ['alpha', 'beta', 'ignored', 'home'])
    const plan = resolveLaunchPlan(
      {
        projectRoot: 'ignored',
        projects: [{ name: 'alpha', root: 'alpha' }, { name: 'beta', root: 'beta' }],
        jarPath,
        javaPath: 'fakejava',
      },
      { cwd: t.dir, env: { DSH_HOME: d.home }, platform: 'win32', probe: probe21, homeDir: d.home },
    )
    const alpha = resolve(t.dir, 'alpha')
    const beta = resolve(t.dir, 'beta')
    assert.equal(plan.mode, 'multi')
    assert.deepEqual(plan.projects, [{ name: 'alpha', root: alpha }, { name: 'beta', root: beta }])
    const expectedFp = createHash('sha256').update(JSON.stringify([['alpha', alpha], ['beta', beta]])).digest('hex').slice(0, 16)
    assert.equal(plan.workspace, join(d.home, 'jcodeindex', 'workspaces', `projects-${expectedFp}`))
    assert.equal(plan.configFile, join(plan.workspace, '.jindexer', 'config.yaml'))
    assert.equal(plan.cwd, plan.workspace)
  assert.deepEqual(plan.args, ['-jar', jarPath, '--project-root', plan.workspace])
    const yaml = readFileSync(plan.configFile, 'utf8')
    assert.equal(yaml, renderWorkspaceConfig(plan.projects))
    assert.match(yaml, /^projects:$/m)
    assert.ok(yaml.includes(`  - name: "alpha"`))
    assert.ok(yaml.includes(`    root: ${JSON.stringify(alpha)}`))
    assert.match(plan.origin, /projects/)
  } finally {
    t.cleanup()
  }
})

test('resolveLaunchPlan rejects duplicate project roots case-insensitively on win32', () => {
  const t = makeTemp()
  try {
    const jarPath = fakeJar(t.dir)
    dirs(t.dir, ['Demo', 'home'])
    assert.throws(
      () => resolveLaunchPlan(
        { projects: [{ name: 'a', root: 'Demo' }, { name: 'b', root: 'demo' }], jarPath, javaPath: 'fakejava' },
        { cwd: t.dir, env: { DSH_HOME: join(t.dir, 'home') }, platform: 'win32', probe: probe21, homeDir: join(t.dir, 'home') },
      ),
      /指向同一根目录/,
    )
  } finally {
    t.cleanup()
  }
})

test('resolveLaunchPlan priority: plugin projectRoot beats env and fallback file', () => {
  const t = makeTemp()
  try {
    const jarPath = fakeJar(t.dir)
    const d = dirs(t.dir, ['pluginroot', 'envroot', 'fileroot', 'home'])
    mkdirSync(join(d.home, 'jcodeindex'), { recursive: true })
    writeFileSync(join(d.home, 'jcodeindex', 'config.json'), JSON.stringify({ projectRoot: d.fileroot }))
    const plan = resolveLaunchPlan(
      { projectRoot: d.pluginroot, jarPath, javaPath: 'fakejava' },
      { cwd: t.dir, env: { DSH_HOME: d.home, JCODEINDEX_PROJECT_ROOT: d.envroot }, platform: 'win32', probe: probe21, homeDir: d.home },
    )
    assert.equal(plan.root, d.pluginroot)
    assert.match(plan.origin, /插件配置 projectRoot/)
  } finally {
    t.cleanup()
  }
})

test('resolveLaunchPlan: env beats fallback file, fallback file used when nothing else is set', () => {
  const t = makeTemp()
  try {
    const jarPath = fakeJar(t.dir)
    const d = dirs(t.dir, ['envroot', 'fileroot', 'home'])
    const configDir = join(d.home, 'jcodeindex')
    mkdirSync(configDir, { recursive: true })
    writeFileSync(join(configDir, 'config.json'), JSON.stringify({ projectRoot: d.fileroot }))

    const viaEnv = resolveLaunchPlan(
      { jarPath, javaPath: 'fakejava' },
      { cwd: t.dir, env: { DSH_HOME: d.home, JCODEINDEX_PROJECT_ROOT: d.envroot }, platform: 'win32', probe: probe21, homeDir: d.home },
    )
    assert.equal(viaEnv.root, d.envroot)
    assert.match(viaEnv.origin, /环境变量 JCODEINDEX_PROJECT_ROOT/)

    const viaFile = resolveLaunchPlan(
      { jarPath, javaPath: 'fakejava' },
      { cwd: t.dir, env: { DSH_HOME: d.home }, platform: 'win32', probe: probe21, homeDir: d.home },
    )
    assert.equal(viaFile.root, d.fileroot)
    assert.match(viaFile.origin, /config\.json$/)
  } finally {
    t.cleanup()
  }
})

test('resolveLaunchPlan reads projects from the fallback file as multi-project mode', () => {
  const t = makeTemp()
  try {
    const jarPath = fakeJar(t.dir)
    const d = dirs(t.dir, ['p1', 'p2', 'home'])
    const configDir = join(d.home, 'jcodeindex')
    mkdirSync(configDir, { recursive: true })
    writeFileSync(join(configDir, 'config.json'), JSON.stringify({
      projects: [{ name: 'one', root: d.p1 }, { name: 'two', root: d.p2 }],
    }))
    const plan = resolveLaunchPlan(
      { jarPath, javaPath: 'fakejava' },
      { cwd: t.dir, env: { DSH_HOME: d.home }, platform: 'win32', probe: probe21, homeDir: d.home },
    )
    assert.equal(plan.mode, 'multi')
    assert.deepEqual(plan.projects, [{ name: 'one', root: d.p1 }, { name: 'two', root: d.p2 }])
    assert.equal(plan.origin, join(configDir, 'config.json'))
  } finally {
    t.cleanup()
  }
})

test('resolveLaunchPlan reports missing project config and malformed fallback files', () => {
  const t = makeTemp()
  try {
    const jarPath = fakeJar(t.dir)
    dirs(t.dir, ['home'])
    const env = { DSH_HOME: join(t.dir, 'home') }
    const opts = { cwd: t.dir, env, platform: 'win32', probe: probe21, homeDir: join(t.dir, 'home') }
    assert.throws(() => resolveLaunchPlan({ jarPath, javaPath: 'fakejava' }, opts), (error) => {
      assert.ok(error instanceof MissingProjectConfigError)
      assert.match(error.message, /尚未配置要索引的 Java 项目/)
      return true
    })

    const configDir = join(t.dir, 'home', 'jcodeindex')
    mkdirSync(configDir, { recursive: true })
    writeFileSync(join(configDir, 'config.json'), '{ not json')
    assert.throws(() => resolveLaunchPlan({ jarPath, javaPath: 'fakejava' }, opts), /无法解析/)
    writeFileSync(join(configDir, 'config.json'), '[]')
    assert.throws(() => resolveLaunchPlan({ jarPath, javaPath: 'fakejava' }, opts), /必须是 JSON 对象/)
    writeFileSync(join(configDir, 'config.json'), JSON.stringify({ projects: [{ name: 'a', root: '' }] }))
    assert.throws(() => resolveLaunchPlan({ jarPath, javaPath: 'fakejava' }, opts), /项目配置无效/)
  } finally {
    t.cleanup()
  }
})

test('resolveLaunchPlan validates directories, javaPath jar and fallback empty config', () => {
  const t = makeTemp()
  try {
    const jarPath = fakeJar(t.dir)
    dirs(t.dir, ['demo', 'file-not-dir-demo', 'home'])
    const base = { cwd: t.dir, env: { DSH_HOME: join(t.dir, 'home') }, platform: 'win32', probe: probe21, homeDir: join(t.dir, 'home') }
    writeFileSync(join(t.dir, 'file-not-dir-demo', 'x'), '')

    assert.throws(() => resolveLaunchPlan({ projectRoot: 'missing-dir', jarPath, javaPath: 'fakejava' }, base), /项目根目录不存在/)
    assert.throws(() => resolveLaunchPlan({ projectRoot: join(t.dir, 'file-not-dir-demo', 'x'), jarPath, javaPath: 'fakejava' }, base), /不是目录/)
    assert.throws(() => resolveLaunchPlan({ projects: [{ name: 'x', root: 'missing-dir' }], jarPath, javaPath: 'fakejava' }, base), /项目 "x" 的根目录不存在/)
    assert.throws(() => resolveLaunchPlan({ projectRoot: 'demo', jarPath: join(t.dir, 'nope.jar'), javaPath: 'fakejava' }, base), /jarPath 指向的文件不存在/)
    assert.throws(() => resolveLaunchPlan({ jarPath, javaPath: 'fakejava' }, base), MissingProjectConfigError)

    const configDir = join(t.dir, 'home', 'jcodeindex')
    mkdirSync(configDir, { recursive: true })
    writeFileSync(join(configDir, 'config.json'), '{}')
    assert.throws(() => resolveLaunchPlan({ jarPath, javaPath: 'fakejava' }, base), MissingProjectConfigError)
  } finally {
    t.cleanup()
  }
})

test('renderWorkspaceConfig quotes names and roots so YAML stays valid', () => {
  const yaml = renderWorkspaceConfig([
    { name: 'order: "core"', root: 'D:\\work\\order service' },
    { name: "it's", root: '/home/me/项目' },
  ])
  assert.match(yaml, /^# Generated by dsh-jcodeindex\./)
  assert.ok(yaml.includes('  - name: "order: \\"core\\""'))
  assert.ok(yaml.includes(`    root: ${JSON.stringify('D:\\work\\order service')}`))
  assert.ok(yaml.includes(`  - name: "it's"`))
  assert.ok(yaml.includes(`    root: ${JSON.stringify('/home/me/项目')}`))
})

test('parseSkillMarkdown splits frontmatter and unquotes simple scalars', () => {
  const parsed = parseSkillMarkdown('\uFEFF---\r\nname: jcodeindex\r\ndescription: "hello: world"\r\nother: \'it\'\'s fine\'\r\n---\r\n\r\n# Title\r\n\r\nBody\r\n')
  assert.deepEqual(parsed.meta, { name: 'jcodeindex', description: 'hello: world', other: "it's fine" })
  assert.equal(parsed.content, '# Title\n\nBody')
  assert.deepEqual(parseSkillMarkdown('no frontmatter').meta, {})
  assert.equal(parseSkillMarkdown('no frontmatter').content, 'no frontmatter')
})

test('bundled SKILL.md is slim (<=4000 chars) and documents the 6 core facades', () => {
  const skill = readBundledSkill()
  const raw = readFileSync(join(process.cwd(), 'skills', 'jcodeindex', 'SKILL.md'), 'utf8')
  assert.equal(skill.name, 'jcodeindex')
  assert.ok(skill.description.length > 30)
  assert.ok(raw.length <= 4000, `SKILL.md 整文件须 <=4000 字符，实际 ${raw.length}`)
  assert.ok(skill.content.length > 1000, `技能正文过短：${skill.content.length}`)
  assert.doesNotMatch(skill.content, /^---$/m)
  for (const tool of ['jcode_impact', 'jcode_routes', 'jcode_beans', 'jcode_config', 'jcode_audit', 'jcode_index']) {
    assert.ok(skill.content.includes(tool), `skill should mention ${tool}`)
  }
  for (const token of ['next.cursor', 'verbose', 'tool_profile=core', 'docs/SKILL-REFERENCE.md', 'mcp__jcodeindex__load_tools', 'uncertain']) {
    assert.ok(skill.content.includes(token), `skill should mention ${token}`)
  }
})

test('full reference handbook is shipped as docs/SKILL-REFERENCE.md', () => {
  const ref = readFileSync(join(process.cwd(), 'docs', 'SKILL-REFERENCE.md'), 'utf8')
  assert.ok(ref.length > 20000, `参考手册过短：${ref.length}`)
  for (const tool of ['index_status', 'reindex', 'find_symbol', 'get_call_graph', 'find_api_routes', 'find_config_bindings', 'find_related_tests', 'detect_dead_code', 'audit_config_tree', 'jcode_impact', 'next.cursor']) {
    assert.ok(ref.includes(tool), `reference should mention ${tool}`)
  }
})
