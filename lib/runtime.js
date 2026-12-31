/**
 * Runtime helpers for dsh-jcodeindex.
 *
 * The plugin ships a Java 21 jar by default. This module also knows how to
 * validate and (only on an explicit user request) download the official
 * GraalVM native-image build from the JCodeIndex GitHub release. Native
 * downloads are verified against pinned SHA-256 values; no shell, tar.exe or
 * unzip installation is used to inspect or extract the archive.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream, chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { Transform, Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { gunzipSync, inflateRawSync } from 'node:zlib'

/** Bundled Java core in vendor/ (reported by the control plane). */
export const JCODEINDEX_VERSION = '3.9.1'
/** Plugin package version (matches package.json; surfaced in local adoption metrics). */
export const PLUGIN_VERSION = '1.14.0'
/** Official release that still carries the pinned GraalVM native archives (kept until a newer native build is verified). */
export const NATIVE_VERSION = '3.2.0'
/** Minimum executable supported by the wrapper (older cores simply lack newer optional fields). */
export const CORE_MIN_VERSION = '2.2.0'
export const NATIVE_RELEASE_BASE = 'https://github.com/Lincoln-cn/JCodeIndexer/releases/download/v3.2.0'
/** @deprecated use NATIVE_RELEASE_BASE — kept for callers that build native asset URLs from it. */
export const RELEASE_BASE = NATIVE_RELEASE_BASE
export const NATIVE_USER_AGENT = `dsh-jcodeindex/${PLUGIN_VERSION}`

/**
 * Managed GraalVM native downloads for 3.2.0, pinned by size and SHA-256.
 * All three archives below were checked against the official
 * checksums-3.2.0.sha256 and the GitHub Release digests. The Windows build was
 * executed (`--version` → v3.2.0); the Linux and macOS builds were verified by
 * archive contents, size, SHA-256 and ELF/Mach-O architecture headers, but
 * could not be executed on the Windows release host. The 2.1.1 binaries have
 * no loopback control plane and must never be installed as 3.2.0 runtimes.
 * Add or change a target here only after re-verifying the official asset.
 */
export const NATIVE_TARGETS = Object.freeze({
  'win32-x64': Object.freeze({
    key: 'win32-x64',
    archive: 'java-code-indexer-3.2.0-windows-amd64.zip',
    format: 'zip',
    executable: 'jindexer.exe',
    size: 33175635,
    sha256: '60ea845c6574e0a2c5d5bee5f722a8795dfc80b4b84b3eb0523496d4fb7af49b',
  }),
  'linux-x64': Object.freeze({
    key: 'linux-x64',
    archive: 'java-code-indexer-3.2.0-linux-amd64.tar.gz',
    format: 'tar.gz',
    executable: 'jindexer',
    size: 33436368,
    sha256: '217643512dd02d55ef85a70b769513c4f09f4b5df2853092ecd2eb89c29cee1f',
  }),
  'darwin-arm64': Object.freeze({
    key: 'darwin-arm64',
    archive: 'java-code-indexer-3.2.0-darwin-arm64.tar.gz',
    format: 'tar.gz',
    executable: 'jindexer',
    size: 33090678,
    sha256: 'a0d3b44dee4a944f7be90e981b012ee2370905adcae2aa20a5fe947e2ab1e767',
  }),
})
export const NATIVE_PUBLISHED = true

const TAG = '[dsh-jcodeindex]'

function messageOf(error) {
  return error && typeof error.message === 'string' ? error.message : String(error)
}

/** Verified managed release target for a platform/arch pair, or null when none is configured. */
export function nativeTarget(platform = process.platform, arch = process.arch) {
  return NATIVE_TARGETS[`${platform}-${arch}`] ?? null
}

export function nativeAssetUrl(target) {
  return `${NATIVE_RELEASE_BASE}/${target.archive}`
}

/** Resolve DSH_HOME consistently with the rest of the plugin. */
export function resolveDshHome(env = process.env, cwd = process.cwd(), homeDir) {
  const configured = typeof env.DSH_HOME === 'string' ? env.DSH_HOME.trim() : ''
  return configured ? resolve(cwd, configured) : join(homeDir ?? homedir(), '.dsh')
}

/** Managed native runtime location: <DSH_HOME>/jcodeindex/runtimes/v3.2.0/<platform>-<arch>/ */
export function managedNativeInfo(dshHome, platform = process.platform, arch = process.arch, targetOverride) {
  const target = targetOverride === undefined ? nativeTarget(platform, arch) : targetOverride
  if (!target) {
    return { supported: false, published: false, installed: false, version: NATIVE_VERSION, platform, arch, reason: `官方 JCodeIndex ${NATIVE_VERSION} 未提供 ${platform}-${arch} 的可校验原生版（本插件已接入 win32-x64、linux-x64、darwin-arm64）；请使用 Java 21+，或填写已有的 2.2.0+ jindexer 可执行文件路径` }
  }
  const dir = join(dshHome, 'jcodeindex', 'runtimes', `v${NATIVE_VERSION}`, target.key || `${platform}-${arch}`)
  const path = join(dir, target.executable)
  return {
    supported: true,
    published: true,
    installed: isFile(path),
    version: NATIVE_VERSION,
    platform,
    arch,
    path,
    dir,
    metadataPath: join(dir, 'runtime.json'),
    asset: target.archive,
    assetUrl: nativeAssetUrl(target),
    archiveSha256: target.sha256,
    format: target.format,
  }
}

function isFile(path) {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/** Run `<native> --version` and report a short, user-facing result. */
export function probeNative(command) {
  const result = spawnSync(command, ['--version'], { encoding: 'utf8', timeout: 15_000, windowsHide: true })
  if (result.error) {
    return { ok: false, version: '', reason: result.error.code === 'ENOENT' ? '找不到原生可执行文件' : messageOf(result.error) }
  }
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim()
  if (result.status !== 0) {
    return { ok: false, version: '', reason: `jindexer --version 退出码 ${result.status}` }
  }
  if (!output) return { ok: false, version: '', reason: 'jindexer --version 没有输出' }
  const line = output.split(/\r?\n/).map((part) => part.trim()).find(Boolean) || ''
  if (!/jcode|java-code-indexer|indexer/i.test(line)) {
    return { ok: false, version: '', reason: `无法识别的原生运行时输出：${line.slice(0, 120)}` }
  }
  return { ok: true, version: line.slice(0, 160), reason: '' }
}

/** True when a `--version` line reports at least JCodeIndex 2.2.0. */
export function isCompatibleCoreVersion(line) {
  const match = typeof line === 'string' ? line.match(/(\d+)\.(\d+)\.(\d+)/) : null
  if (!match) return false
  const actual = match.slice(1).map(Number)
  const required = CORE_MIN_VERSION.split('.').map(Number)
  for (let i = 0; i < 3; i += 1) {
    if (actual[i] !== required[i]) return actual[i] > required[i]
  }
  return true
}

/** Find and validate a usable native executable. Throws a readable error when none is available. */
export function resolveNative(config = {}, options = {}) {
  const cwd = options.cwd ?? process.cwd()
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const arch = options.arch ?? process.arch
  const dshHome = options.dshHome ?? resolveDshHome(env, cwd, options.homeDir)
  const probe = options.probeNative ?? probeNative
  const explicit = typeof config.nativePath === 'string' ? config.nativePath.trim() : ''
  let path
  let source
  if (explicit) {
    path = resolve(cwd, explicit)
    if (!isFile(path)) {
      throw new Error(`${TAG} nativePath 指向的原生可执行文件不存在：${path}`)
    }
    source = 'nativePath'
  } else {
    const managed = managedNativeInfo(dshHome, platform, arch)
    if (!managed.supported) throw new Error(`${TAG} ${managed.reason}。请安装 JDK 21+ 并填写 javaPath 使用 Java 模式。`)
    if (!managed.installed) {
      throw new Error(`${TAG} 尚未安装 JCodeIndex 原生运行时（${managed.asset}）。可在插件设置页点击“下载原生版”，或在 nativePath 中填写已有的 jindexer 可执行文件。`)
    }
    path = managed.path
    source = 'managed'
  }
  const result = probe(path)
  if (!result.ok) {
    throw new Error(`${TAG} 原生运行时不可用（${path}）：${result.reason}`)
  }
  if (!isCompatibleCoreVersion(result.version)) {
    throw new Error(`${TAG} 原生运行时版本不兼容（${path}）：需要 JCodeIndex ${CORE_MIN_VERSION}+，实际为 ${result.version || '未知版本'}。旧版缺少控制面，请改用 Java 21+ 的内置运行时。`)
  }
  return { runtimeKind: 'native', nativePath: path, nativeVersion: result.version, nativeSource: source }
}

function readExact(buf, start, length) {
  if (start < 0 || length <= 0 || start + length > buf.length) throw new Error('压缩包结构损坏')
  return buf.subarray(start, start + length)
}

/**
 * Extract one well-known executable from a ZIP archive entirely in memory.
 * Entry names are inspected only; nothing is written under an archive path.
 */
export function extractFromZip(buffer, wantedName) {
  let eocd = -1
  const min = Math.max(0, buffer.length - 0xffff - 22)
  for (let i = buffer.length - 22; i >= min; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('ZIP 缺少中央目录')
  const total = buffer.readUInt16LE(eocd + 10)
  let offset = buffer.readUInt32LE(eocd + 16)
  const expected = wantedName.toLowerCase()
  for (let i = 0; i < total; i += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error('ZIP 中央目录损坏')
    const method = buffer.readUInt16LE(offset + 10)
    const compressedSize = buffer.readUInt32LE(offset + 20)
    const uncompressedSize = buffer.readUInt32LE(offset + 24)
    const nameLen = buffer.readUInt16LE(offset + 28)
    const extraLen = buffer.readUInt16LE(offset + 30)
    const commentLen = buffer.readUInt16LE(offset + 32)
    const localOffset = buffer.readUInt32LE(offset + 42)
    const name = readExact(buffer, offset + 46, nameLen).toString('utf8')
    if (name.replace(/\\/g, '/').split('/').pop().toLowerCase() === expected) {
      if (buffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('ZIP 本地文件头损坏')
      const localNameLen = buffer.readUInt16LE(localOffset + 26)
      const localExtraLen = buffer.readUInt16LE(localOffset + 28)
      const dataStart = localOffset + 30 + localNameLen + localExtraLen
      const compressed = readExact(buffer, dataStart, compressedSize)
      let data
      if (method === 0) data = Buffer.from(compressed)
      else if (method === 8) data = inflateRawSync(compressed)
      else throw new Error(`ZIP 条目使用了不支持的压缩方式 ${method}`)
      if (data.length !== uncompressedSize) throw new Error('ZIP 条目解压后长度不符')
      return data
    }
    offset += 46 + nameLen + extraLen + commentLen
  }
  throw new Error(`压缩包中找不到 ${wantedName}`)
}

/** Extract a named executable from a gzip-compressed tar archive without touching the disk. */
export function extractFromTarGz(buffer, wantedName) {
  const tar = gunzipSync(buffer)
  const expected = wantedName.toLowerCase()
  let offset = 0
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512)
    if (header.every((byte) => byte === 0)) break
    const rawName = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '')
    const sizeText = header.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim()
    const size = Number.parseInt(sizeText || '0', 8)
    const type = String.fromCharCode(header[156] || 48)
    const name = rawName.replace(/\\/g, '/')
    if ((type === '0' || type === '\0') && name.split('/').pop().toLowerCase() === expected) {
      if (!Number.isFinite(size) || size < 0 || offset + 512 + size > tar.length) throw new Error('tar 条目长度无效')
      return Buffer.from(tar.subarray(offset + 512, offset + 512 + size))
    }
    offset += 512 + Math.ceil((Number.isFinite(size) ? size : 0) / 512) * 512
  }
  throw new Error(`压缩包中找不到 ${wantedName}`)
}

export function extractNativeArchive(buffer, target) {
  return target.format === 'zip' ? extractFromZip(buffer, target.executable) : extractFromTarGz(buffer, target.executable)
}

function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex')
}

/**
 * Stateful download coordinator owned by one plugin instance.
 * A download is only started by an explicit UI/API action; nothing runs at startup.
 */
export function createRuntimeManager(options = {}) {
  const env = options.env ?? process.env
  const cwd = options.cwd ?? process.cwd()
  const platform = options.platform ?? process.platform
  const arch = options.arch ?? process.arch
  const dshHome = options.dshHome ?? resolveDshHome(env, cwd, options.homeDir)
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const probe = options.probeNative ?? probeNative
  const logger = options.logger
  const pinnedTarget = options.target ?? nativeTarget(platform, arch)
  let state = null
  let controller = null
  let running = null
  let cancelRequested = false

  function snapshot() {
    return state ? { ...state } : { phase: 'idle' }
  }

  function cancel() {
    // Downloads are cancellable; the short checksum/extract/rename phase is not interruptible.
    if (!controller || !state || state.phase !== 'downloading' || cancelRequested) return false
    cancelRequested = true
    controller.abort()
    state = { ...state, phase: 'cancelled', message: '已取消下载', finishedAt: Date.now() }
    return true
  }

  async function install(force = false) {
    const managed = managedNativeInfo(dshHome, platform, arch, pinnedTarget)
    if (!managed.supported) throw new Error(`${TAG} ${managed.reason}`)
    const target = pinnedTarget
    if (!target) throw new Error(`${TAG} 没有适用于 ${platform}-${arch} 的原生运行时`)
    if (managed.installed && !force) {
      const result = probe(managed.path)
      if (result.ok && isCompatibleCoreVersion(result.version)) {
        state = { phase: 'done', percent: 100, received: target.size, total: target.size, message: `已找到原生运行时 ${result.version}`, path: managed.path, installedAt: Date.now() }
        return snapshot()
      }
    }
    if (running) return running
    if (typeof fetchImpl !== 'function') throw new Error(`${TAG} 当前 Node 运行时不支持 fetch，无法下载原生版。`)

    let timer
    controller = new AbortController()
    cancelRequested = false
    timer = setTimeout(() => controller?.abort(), 10 * 60_000)
    if (typeof timer.unref === 'function') timer.unref()
    const signal = controller.signal
    const work = (async () => {
      const startedAt = Date.now()
      const part = join(managed.dir, `download-${startedAt}.part`)
      const exeTmp = join(managed.dir, `.jindexer-${startedAt}.tmp`)
      try {
        mkdirSync(managed.dir, { recursive: true })
        state = { phase: 'downloading', received: 0, total: target.size, percent: 0, asset: target.archive, startedAt, message: '正在连接 GitHub Releases…' }
        const response = await fetchImpl(nativeAssetUrl(target), { redirect: 'follow', signal, headers: { 'user-agent': NATIVE_USER_AGENT } })
        if (!response.ok || !response.body) throw new Error(`下载失败：HTTP ${response.status} ${response.statusText}`)
        const total = Number(response.headers.get('content-length')) || target.size
        const hash = createHash('sha256')
        let received = 0
        let lastPercent = -1
        const sink = new Transform({
          transform(chunk, _encoding, callback) {
            received += chunk.length
            hash.update(chunk)
            const percent = Math.min(99, Math.floor((received / total) * 100))
            if (percent !== lastPercent) {
              lastPercent = percent
              state = { ...state, phase: 'downloading', received, total, percent, message: `正在下载原生版 ${percent}%` }
            }
            callback(null, chunk)
          },
        })
        await pipeline(Readable.fromWeb(response.body), sink, createWriteStream(part))
        if (signal.aborted) throw new Error(cancelRequested ? '下载已取消' : '下载超时或连接中断')
        if (received !== target.size) throw new Error(`下载文件大小不符：期望 ${target.size} 字节，实际 ${received} 字节`)
        const digest = hash.digest('hex')
        if (digest !== target.sha256) throw new Error(`下载的压缩包 SHA-256 校验失败：期望 ${target.sha256}，实际 ${digest}`)
        state = { ...state, phase: 'verifying', received, total, percent: 99, message: 'SHA-256 校验通过，正在准备解压…' }
        const archive = await readFileAsync(part)
        const executable = extractNativeArchive(archive, target)
        if (!executable.length) throw new Error('压缩包中的 jindexer 可执行文件为空')
        writeFileSync(exeTmp, executable)
        if (platform !== 'win32') chmodSync(exeTmp, 0o755)
        // After the archive is verified and extracted, atomically (POSIX) or explicitly (Windows)
        // replace a missing/corrupt/older executable. Windows cannot rename over an existing file.
        if (existsSync(managed.path)) rmSync(managed.path, { force: true })
        renameSync(exeTmp, managed.path)
        const metadata = {
          version: NATIVE_VERSION,
          platform,
          arch,
          asset: target.archive,
          archiveSha256: target.sha256,
          executableSha256: sha256Hex(executable),
          path: managed.path,
          installedAt: new Date().toISOString(),
        }
        writeFileSync(managed.metadataPath, `${JSON.stringify(metadata, null, 2)}\n`, 'utf8')
        state = { phase: 'done', received, total, percent: 100, asset: target.archive, path: managed.path, startedAt, finishedAt: Date.now(), message: `原生运行时 ${NATIVE_VERSION} 已安装` }
        return snapshot()
      } catch (error) {
        const cancelled = cancelRequested
        const abortedWhileWaiting = Boolean(signal.aborted) && !cancelled
        const message = cancelled ? '下载已取消，未安装任何文件。' : abortedWhileWaiting ? '下载超时或连接中断，未安装任何文件。' : messageOf(error)
        state = { phase: cancelled ? 'cancelled' : 'error', received: state?.received ?? 0, total: state?.total ?? target.size, percent: state?.percent ?? 0, startedAt, finishedAt: Date.now(), message }
        if (logger) logger.warn(`${TAG} 下载原生运行时失败：${message}`)
        throw error
      } finally {
        clearTimeout(timer)
        rmSync(part, { force: true })
        rmSync(exeTmp, { force: true })
        cancelRequested = false
        controller = null
        running = null
      }
    })()
    running = work
    // A background download must never become an unhandled rejection.
    work.catch(() => {})
    // `downloadNative` observes the terminal snapshot to switch runtimeMode only after success.
    return work
  }

  function start(force = false) {
    try {
      return Promise.resolve(install(force))
    } catch (error) {
      return Promise.reject(error)
    }
  }

  return {
    dshHome,
    platform,
    arch,
    managed: () => managedNativeInfo(dshHome, platform, arch, pinnedTarget),
    snapshot,
    start,
    cancel,
    isRunning: () => Boolean(running),
  }
}

async function readFileAsync(path) {
  const { readFile } = await import('node:fs/promises')
  return readFile(path)
}

export { isFile, messageOf, sha256Hex }
