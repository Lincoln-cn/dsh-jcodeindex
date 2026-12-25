import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { gzipSync, deflateRawSync } from 'node:zlib'
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PassThrough, Readable } from 'node:stream'

import { inspectRuntimes, resolveLaunchPlan, resolveRuntime } from '../lib/index.js'
import {
  JCODEINDEX_VERSION, NATIVE_TARGETS, NATIVE_VERSION, createRuntimeManager, extractFromTarGz, extractFromZip,
  extractNativeArchive, managedNativeInfo, nativeAssetUrl, nativeTarget, resolveDshHome, resolveNative,
} from '../lib/runtime.js'

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-jcodeindex-runtime-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

const unix = { platform: 'linux', cwd: '/', homeDir: '/home/u', env: {}, arch: 'x64' }
const javaOk = (options = {}) => ({ ok: true, version: options.version ?? '21.0.7', major: options.major ?? 21, reason: '' })
const nativeOk = { ok: true, version: 'java-code-indexer v2.2.0', reason: '' }

test('bundled 3.3.0 core is decoupled from 3.2.0 managed native downloads pinned to three verified official archives', () => {
  assert.equal(JCODEINDEX_VERSION, '3.3.0')
  assert.equal(NATIVE_VERSION, '3.2.0')
  assert.deepEqual(Object.keys(NATIVE_TARGETS), ['win32-x64', 'linux-x64', 'darwin-arm64'])
  assert.deepEqual(
    Object.values(NATIVE_TARGETS).map(({ key, archive, format, executable, size, sha256 }) => ({ key, archive, format, executable, size, sha256 })),
    [
      { key: 'win32-x64', archive: 'java-code-indexer-3.2.0-windows-amd64.zip', format: 'zip', executable: 'jindexer.exe', size: 33175635, sha256: '60ea845c6574e0a2c5d5bee5f722a8795dfc80b4b84b3eb0523496d4fb7af49b' },
      { key: 'linux-x64', archive: 'java-code-indexer-3.2.0-linux-amd64.tar.gz', format: 'tar.gz', executable: 'jindexer', size: 33436368, sha256: '217643512dd02d55ef85a70b769513c4f09f4b5df2853092ecd2eb89c29cee1f' },
      { key: 'darwin-arm64', archive: 'java-code-indexer-3.2.0-darwin-arm64.tar.gz', format: 'tar.gz', executable: 'jindexer', size: 33090678, sha256: 'a0d3b44dee4a944f7be90e981b012ee2370905adcae2aa20a5fe947e2ab1e767' },
    ],
  )
  assert.equal(nativeTarget('win32', 'x64').executable, 'jindexer.exe')
  assert.equal(nativeAssetUrl(nativeTarget('linux', 'x64')), 'https://github.com/Lincoln-cn/JCodeIndexer/releases/download/v3.2.0/java-code-indexer-3.2.0-linux-amd64.tar.gz')
  assert.equal(nativeAssetUrl({ archive: 'future.zip' }), 'https://github.com/Lincoln-cn/JCodeIndexer/releases/download/v3.2.0/future.zip')
  assert.equal(nativeTarget('freebsd', 'x64'), null)
  assert.equal(nativeTarget('win32', 'arm64'), null)
  assert.equal(nativeTarget('darwin', 'x64'), null)
})

test('resolveDshHome stays stable and managedNativeInfo describes verified managed downloads', (t) => {
  assert.equal(resolveDshHome({ DSH_HOME: ' C:/dsh-data ' }, '/work', '/home/u'), resolve('C:/dsh-data'))
  assert.equal(resolveDshHome({}, '/work', '/home/u'), join('/home/u', '.dsh'))
  const dir = tempDir(t)
  const info = managedNativeInfo(dir, 'win32', 'x64')
  assert.equal(info.supported, true)
  assert.equal(info.published, true)
  assert.equal(info.installed, false)
  assert.equal(info.path, join(dir, 'jcodeindex', 'runtimes', 'v3.2.0', 'win32-x64', 'jindexer.exe'))
  assert.equal(info.assetUrl, 'https://github.com/Lincoln-cn/JCodeIndexer/releases/download/v3.2.0/java-code-indexer-3.2.0-windows-amd64.zip')
  assert.equal(info.archiveSha256, NATIVE_TARGETS['win32-x64'].sha256)
  assert.equal(info.reason, undefined)
  const unsupported = managedNativeInfo(dir, 'win32', 'arm64')
  assert.equal(unsupported.supported, false)
  assert.equal(unsupported.installed, false)
  assert.equal(unsupported.path, undefined)
  assert.match(unsupported.reason, /未提供 win32-arm64 的可校验原生版/)
  assert.match(unsupported.reason, /2\.2\.0\+/)
})

test('resolveNative accepts explicit 2.2+ binaries and rejects legacy native binaries', (t) => {
  const dir = tempDir(t)
  const explicit = join(dir, 'custom-jindexer.exe')
  writeFileSync(explicit, 'fake')
  let calls = 0
  const resolved = resolveNative({ nativePath: explicit }, {
    ...unix, dshHome: dir, probeNative: (command) => {
      calls += 1
      assert.equal(command, explicit)
      return nativeOk
    },
  })
  assert.equal(resolved.runtimeKind, 'native')
  assert.equal(resolved.nativePath, explicit)
  assert.equal(resolved.nativeSource, 'nativePath')
  assert.equal(resolved.nativeVersion, nativeOk.version)
  assert.equal(calls, 1)

  assert.throws(() => resolveNative({ nativePath: join(dir, 'missing.exe') }, { ...unix, dshHome: dir }), /nativePath 指向的原生可执行文件不存在/)
  assert.throws(() => resolveNative({}, { ...unix, dshHome: dir }), /尚未安装 JCodeIndex 原生运行时（java-code-indexer-3\.2\.0-linux-amd64\.tar\.gz）.*下载原生版/)
  assert.throws(() => resolveNative({}, { ...unix, dshHome: dir, platform: 'win32', arch: 'arm64' }), /未提供 win32-arm64 的可校验原生版.*Java 21\+/)
  assert.throws(
    () => resolveNative({ nativePath: explicit }, { ...unix, dshHome: dir, probeNative: () => ({ ok: true, version: 'java-code-indexer v2.1.1', reason: '' }) }),
    /版本不兼容.*需要 JCodeIndex 2\.2\.0\+.*2\.1\.1/,
  )
  assert.throws(
    () => resolveNative({ nativePath: explicit }, { ...unix, dshHome: dir, probeNative: () => ({ ok: false, version: '', reason: 'boom' }) }),
    /原生运行时不可用.*boom/,
  )
})

function makeZip(entries) {
  const local = []
  const central = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const raw = Buffer.from(entry.data)
    const method = entry.deflate ? 8 : 0
    const data = method === 8 ? deflateRawSync(raw) : raw
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(0x0800, 6)
    header.writeUInt16LE(method, 8)
    header.writeUInt32LE(data.length, 18)
    header.writeUInt32LE(raw.length, 22)
    header.writeUInt16LE(name.length, 26)
    local.push(header, name, data)
    const dir = Buffer.alloc(46)
    dir.writeUInt32LE(0x02014b50, 0)
    dir.writeUInt16LE(method, 10)
    dir.writeUInt32LE(data.length, 20)
    dir.writeUInt32LE(raw.length, 24)
    dir.writeUInt16LE(name.length, 28)
    dir.writeUInt32LE(offset, 42)
    central.push(dir, name)
    offset += header.length + name.length + data.length
  }
  const dirSize = central.reduce((sum, buf) => sum + buf.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(dirSize, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, ...central, end])
}

function makeTar(entries) {
  const blocks = []
  for (const entry of entries) {
    const header = Buffer.alloc(512)
    const name = Buffer.from(entry.name, 'utf8')
    name.copy(header, 0, 0, Math.min(name.length, 100))
    header.write('0000755\0', 100, 'ascii')
    header.write('0000000\0', 108, 'ascii')
    header.write('0000000\0', 116, 'ascii')
    header.write(`${entry.data.length.toString(8).padStart(11, '0')}\0`, 124, 'ascii')
    header.write('00000000000\0', 136, 'ascii')
    header.fill(0x20, 148, 156)
    header[156] = 0x30 // regular file
    const data = Buffer.from(entry.data)
    blocks.push(header, data)
    const padded = Math.ceil(data.length / 512) * 512
    if (padded > data.length) blocks.push(Buffer.alloc(padded - data.length))
  }
  blocks.push(Buffer.alloc(1024))
  return gzipSync(Buffer.concat(blocks))
}

test('extractFromZip returns only the named executable, stored or deflated', () => {
  const exe = Buffer.from('MZ fake jindexer payload\0with bytes')
  const archive = makeZip([
    { name: 'jindexer-2.1.1/README.txt', data: 'docs', deflate: true },
    { name: 'jindexer-2.1.1/nested/JINDEXER.EXE', data: exe, deflate: true },
    { name: 'jindexer-2.1.1/other.bin', data: 'x'.repeat(1000), deflate: false },
  ])
  assert.deepEqual(extractFromZip(archive, 'jindexer.exe'), exe)
  const stored = makeZip([{ name: 'a/jindexer.exe', data: exe, deflate: false }])
  assert.deepEqual(extractFromZip(stored, 'jindexer.exe'), exe)
  assert.throws(() => extractFromZip(archive, 'missing.exe'), /压缩包中找不到 missing.exe/)
  assert.throws(() => extractFromZip(Buffer.from('not a zip'), 'jindexer.exe'), /ZIP/)
})

test('extractFromTarGz returns the named regular file and decodes a gzip archive', () => {
  const exe = Buffer.from('\x7fELF fake jindexer payload\n')
  const archive = makeTar([
    { name: 'jindexer-2.1.1/README.txt', data: 'read me first' },
    { name: 'jindexer-2.1.1/bin/jindexer', data: exe },
  ])
  assert.deepEqual(extractFromTarGz(archive, 'jindexer'), exe)
  assert.throws(() => extractFromTarGz(archive, 'jindexer.exe'), /压缩包中找不到 jindexer.exe/)
})

test('extractNativeArchive dispatches by pinned target format', (t) => {
  const exe = Buffer.from('fake-native')
  const dir = tempDir(t)
  const win = join(dir, 'win.zip')
  writeFileSync(win, makeZip([{ name: 'dir/jindexer.exe', data: exe, deflate: true }]))
  assert.deepEqual(extractNativeArchive(readFileSync(win), { platform: 'win32', arch: 'x64', format: 'zip', executable: 'jindexer.exe' }), exe)
  const linux = join(dir, 'linux.tgz')
  writeFileSync(linux, makeTar([{ name: 'dir/jindexer', data: exe }]))
  assert.deepEqual(extractNativeArchive(readFileSync(linux), { platform: 'linux', arch: 'x64', format: 'tar.gz', executable: 'jindexer' }), exe)
})

test('resolveRuntime honors java, native and auto preference order', (t) => {
  const dir = tempDir(t)
  const exe = join(dir, 'jindexer.exe')
  const java = join(dir, 'java.exe')
  writeFileSync(exe, 'fake')
  writeFileSync(java, 'fake')
  const base = { ...unix, dshHome: dir, probeNative: () => nativeOk }
  const yes = () => javaOk()
  const no = () => ({ ok: false, version: '', major: Number.NaN, reason: 'no java' })

  assert.equal(resolveRuntime({ javaPath: java }, { ...base, probe: yes }).runtimeKind, 'java')
  const fallback = resolveRuntime({ runtimeMode: 'auto', javaPath: java, nativePath: exe }, { ...base, probe: no })
  assert.equal(fallback.runtimeKind, 'native')
  assert.equal(fallback.command, exe)
  assert.equal(fallback.jarPath, undefined)
  assert.throws(
    () => resolveRuntime({ runtimeMode: 'java', javaPath: java }, { ...base, probe: no }),
    /未找到可用的 Java 21\+ 运行时/,
  )
  let probedJava = 0
  const nativeOnly = resolveRuntime({ runtimeMode: 'native', javaPath: java, nativePath: exe }, {
    ...base, probe: () => { probedJava += 1; return yes() },
  })
  assert.equal(nativeOnly.runtimeKind, 'native')
  assert.equal(probedJava, 0, 'strict native mode must not probe Java')
  assert.throws(
    () => resolveRuntime({ runtimeMode: 'auto', javaPath: java, nativePath: join(dir, 'missing.exe') }, { ...base, probe: no }),
    /未找到可用的 JCodeIndex 运行时.*Java 21\+.*原生版/s,
  )
  assert.throws(
    () => resolveRuntime({ runtimeMode: 'auto', javaPath: java, nativePath: join(dir, 'missing.exe') }, { ...base, probe: () => javaOk({ major: 17 }) }),
    /主版本 17）低于要求的 21/,
  )
})

test('native launch plans omit jarPath and use --project-root directly', (t) => {
  const dir = tempDir(t)
  const project = join(dir, 'project')
  const exe = join(dir, 'jindexer.exe')
  mkdirSync(project)
  writeFileSync(exe, 'fake')
  const plan = resolveLaunchPlan({ projectRoot: project, runtimeMode: 'native', nativePath: exe }, {
    ...unix, dshHome: dir, probeNative: () => nativeOk,
  })
  assert.equal(plan.runtimeKind, 'native')
  assert.equal(plan.command, exe)
  assert.equal(plan.jarPath, undefined)
  assert.deepEqual(plan.args, ['--project-root', project, '--no-auto-index-on-start'])
  assert.equal(plan.dataDir, join(project, '.jindexer'))
  assert.equal(plan.cwd, project)
})

test('inspectRuntimes is non-throwing and reports active, fallback and managed state', (t) => {
  const dir = tempDir(t)
  const exe = join(dir, 'jindexer.exe')
  const java = join(dir, 'java.exe')
  writeFileSync(exe, 'fake')
  writeFileSync(java, 'fake')
  const options = { ...unix, dshHome: dir, probe: () => javaOk(), probeNative: () => nativeOk }
  const auto = inspectRuntimes({ runtimeMode: 'auto', javaPath: java, nativePath: exe }, options)
  assert.equal(auto.active.kind, 'java')
  assert.equal(auto.active.path, java)
  assert.equal(auto.error, '')
  assert.equal(auto.managed.supported, true)
  assert.equal(auto.managed.installed, false)
  assert.equal(auto.managed.reason, '')
  assert.equal(auto.managed.path, join(dir, 'jcodeindex', 'runtimes', 'v3.2.0', 'linux-x64', 'jindexer'))

  const native = inspectRuntimes({ runtimeMode: 'native', javaPath: java, nativePath: exe }, {
    ...options, probe: () => ({ ok: false, version: '', major: Number.NaN, reason: 'no java' }),
  })
  assert.equal(native.active.kind, 'native')
  assert.equal(native.java.ok, false)
  assert.equal(native.native.ok, true)

  const none = inspectRuntimes({ runtimeMode: 'java', javaPath: java }, {
    ...options, probe: () => ({ ok: false, version: '', major: Number.NaN, reason: 'no java' }),
  })
  assert.equal(none.active, null)
  assert.match(none.error, /未找到可用的 Java 21\+/)

  const manager = createRuntimeManager({ ...options, fetchImpl: async () => { throw new Error('network must not be used for status') } })
  assert.deepEqual(manager.snapshot(), { phase: 'idle' })
  assert.equal(manager.cancel(), false)
  assert.equal(manager.managed().path, auto.managed.path)
})

function fakeTarget(archive, executable = 'jindexer.exe', overrides = {}) {
  return {
    platform: 'win32', arch: 'x64', format: 'zip', executable, archive: 'fake-native.zip',
    size: archive.length, sha256: createHash('sha256').update(archive).digest('hex'), ...overrides,
  }
}

function fakeResponse(stream, length) {
  return new Response(Readable.toWeb(stream), { status: 200, headers: { 'content-length': String(length) } })
}

test('createRuntimeManager verifies, extracts and installs only after an explicit start', async (t) => {
  const dir = tempDir(t)
  const payload = Buffer.from('MZ-verified-native-binary')
  const archive = makeZip([{ name: 'jindexer-2.2.0/jindexer.exe', data: payload, deflate: true }])
  const target = fakeTarget(archive)
  let requests = 0
  const manager = createRuntimeManager({
    platform: 'win32', arch: 'x64', dshHome: dir, target, probeNative: () => nativeOk,
    fetchImpl: async (url, init) => {
      requests += 1
  assert.equal(url, 'https://github.com/Lincoln-cn/JCodeIndexer/releases/download/v3.2.0/fake-native.zip')
      assert.equal(init.redirect, 'follow')
  assert.equal(init.headers['user-agent'], 'dsh-jcodeindex/1.3.0')
      assert.ok(init.signal instanceof AbortSignal)
      const stream = new PassThrough()
      queueMicrotask(() => { stream.write(archive.subarray(0, 10)); stream.end(archive.subarray(10)) })
      return fakeResponse(stream, archive.length)
    },
  })
  assert.deepEqual(manager.snapshot(), { phase: 'idle' })
  assert.equal(requests, 0)
  const pending = manager.start()
  const done = await pending
  assert.equal(done.phase, 'done')
  assert.equal(done.percent, 100)
  assert.equal(requests, 1)
  const info = managedNativeInfo(dir, 'win32', 'x64', { key: 'win32-x64', executable: 'jindexer.exe' })
  assert.deepEqual(readFileSync(info.path), payload)
  const metadata = JSON.parse(readFileSync(info.metadataPath, 'utf8'))
  assert.equal(metadata.archiveSha256, target.sha256)
  assert.equal(metadata.executableSha256, createHash('sha256').update(payload).digest('hex'))
  assert.equal(manager.snapshot().path, info.path)
  assert.equal(manager.cancel(), false)
})

test('createRuntimeManager replaces a corrupt existing managed executable on Windows after verification', async (t) => {
  const dir = tempDir(t)
  const info = managedNativeInfo(dir, 'win32', 'x64', { key: 'win32-x64', executable: 'jindexer.exe' })
  mkdirSync(info.dir, { recursive: true })
  writeFileSync(info.path, 'old corrupt binary')
  const payload = Buffer.from('fresh native binary')
  const archive = makeZip([{ name: 'bundle/jindexer.exe', data: payload, deflate: false }])
  const manager = createRuntimeManager({
    platform: 'win32', arch: 'x64', dshHome: dir, target: fakeTarget(archive),
    probeNative: () => ({ ok: false, version: '', reason: 'corrupt executable' }),
    fetchImpl: async () => new Response(archive, { status: 200, headers: { 'content-length': String(archive.length) } }),
  })
  const done = await manager.start()
  assert.equal(done.phase, 'done')
  assert.deepEqual(readFileSync(info.path), payload)
})

test('createRuntimeManager rejects a checksum mismatch without touching an existing executable', async (t) => {
  const dir = tempDir(t)
  const info = managedNativeInfo(dir, 'win32', 'x64', { key: 'win32-x64', executable: 'jindexer.exe' })
  mkdirSync(info.dir, { recursive: true })
  writeFileSync(info.path, 'old corrupt binary')
  const archive = makeZip([{ name: 'bundle/jindexer.exe', data: Buffer.from('unexpected bytes'), deflate: true }])
  const target = fakeTarget(archive, 'jindexer.exe', { sha256: '0'.repeat(64) })
  const warnings = []
  const manager = createRuntimeManager({
    platform: 'win32', arch: 'x64', dshHome: dir, target, logger: { warn: (message) => warnings.push(message) },
    probeNative: () => ({ ok: false, version: '', reason: 'corrupt executable' }),
    fetchImpl: async () => new Response(archive, { status: 200, headers: { 'content-length': String(archive.length) } }),
  })
  await assert.rejects(() => manager.start(), /SHA-256 校验失败/)
  assert.equal(manager.snapshot().phase, 'error')
  assert.match(warnings[0], /SHA-256 校验失败/)
  assert.equal(readFileSync(info.path, 'utf8'), 'old corrupt binary')
  assert.deepEqual(readdirSync(info.dir), ['jindexer.exe'])
})

test('createRuntimeManager cancellation aborts an in-flight download and leaves no partial files', async (t) => {
  const dir = tempDir(t)
  const archive = makeZip([{ name: 'bundle/jindexer.exe', data: Buffer.from('payload'), deflate: true }])
  let started
  const ready = new Promise((resolve) => { started = resolve })
  const manager = createRuntimeManager({
    platform: 'win32', arch: 'x64', dshHome: dir, target: fakeTarget(archive),
    fetchImpl: async (_url, init) => {
      const stream = new PassThrough()
      stream.write(archive.subarray(0, 4))
      init.signal.addEventListener('abort', () => stream.destroy(new Error('aborted by signal')), { once: true })
      started()
      return fakeResponse(stream, archive.length)
    },
  })
  const pending = manager.start()
  await ready
  assert.equal(manager.snapshot().phase, 'downloading')
  assert.equal(manager.cancel(), true)
  await assert.rejects(() => pending)
  assert.equal(manager.snapshot().phase, 'cancelled')
  assert.equal(manager.isRunning(), false)
  assert.equal(manager.cancel(), false)
  const info = managedNativeInfo(dir, 'win32', 'x64', { key: 'win32-x64', executable: 'jindexer.exe' })
  assert.equal(existsSync(info.path), false)
  assert.deepEqual(readdirSync(info.dir), [])
})
