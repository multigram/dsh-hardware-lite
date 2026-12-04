import { execFile } from 'node:child_process'
import { access, mkdir, readFile, realpath, stat } from 'node:fs/promises'
import { constants as fsConstants } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const DEFAULT_TIMEOUT_MS = 60_000
const MAX_OUTPUT_BUFFER = 8 * 1024 * 1024

function windowsKiCadCandidates() {
  const roots = [
    process.env.ProgramFiles || 'C:\\Program Files',
    process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)',
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Programs') : null,
  ].filter(Boolean)

  const versions = ['10.0', '9.0', '8.0', '7.0']
  const list = []
  for (const root of roots) {
    for (const ver of versions) {
      list.push(join(root, 'KiCad', ver, 'bin', 'kicad-cli.exe'))
    }
    list.push(join(root, 'KiCad', 'bin', 'kicad-cli.exe'))
  }
  return list
}

function macKiCadCandidates() {
  return [
    '/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli',
    '/opt/homebrew/bin/kicad-cli',
    '/usr/local/bin/kicad-cli',
  ]
}

function linuxKiCadCandidates() {
  return [
    '/usr/bin/kicad-cli',
    '/usr/local/bin/kicad-cli',
    '/snap/bin/kicad-cli',
  ]
}

const ALLOWED_CLI_BASENAMES = new Set(
  process.platform === 'win32' ? ['kicad-cli.exe'] : ['kicad-cli'],
)

export function isAllowedKiCadCliBasename(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) return false
  return ALLOWED_CLI_BASENAMES.has(basename(filePath.trim()).toLowerCase())
}

/**
 * Verify that a candidate path points to a real, existing `kicad-cli` binary
 * (follows symlinks via `realpath` so arbitrary executables cannot be launched).
 */
export async function verifyKiCadCliPath(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) return null
  const trimmed = filePath.trim()
  if (!isAbsolute(trimmed)) return null
  if (!isAllowedKiCadCliBasename(trimmed)) return null

  try {
    await access(trimmed, process.platform === 'win32' ? fsConstants.F_OK : fsConstants.X_OK)
    const canonical = await realpath(trimmed)
    if (!isAllowedKiCadCliBasename(canonical)) return null
    const info = await stat(canonical)
    if (!info.isFile()) return null
    return canonical
  } catch {
    return null
  }
}

/**
 * Locate a verified `kicad-cli` executable across user plugin config, env vars,
 * standard KiCad installation directories, and PATH (strictly limited to `kicad-cli`).
 */
export async function findKiCadCli(configuredPath) {
  const candidates = []
  if (configuredPath) candidates.push(configuredPath)
  if (process.env.KICAD_CLI) candidates.push(process.env.KICAD_CLI)
  if (process.env.KICAD_CLI_PATH) candidates.push(process.env.KICAD_CLI_PATH)

  if (process.platform === 'win32') {
    candidates.push(...windowsKiCadCandidates())
  } else if (process.platform === 'darwin') {
    candidates.push(...macKiCadCandidates())
  } else {
    candidates.push(...linuxKiCadCandidates())
  }

  for (const candidate of candidates) {
    const verified = await verifyKiCadCliPath(candidate)
    if (verified) {
      return verified
    }
  }

  // Fallback to fixed `kicad-cli` binary name on PATH (never user/model-controlled)
  const fallbackName = process.platform === 'win32' ? 'kicad-cli.exe' : 'kicad-cli'
  try {
    const { stdout } = await execFileAsync(fallbackName, ['--version'], {
      timeout: 5_000,
      windowsHide: true,
    })
    if (typeof stdout === 'string' && /^\d+\.\d+/.test(stdout.trim())) {
      return fallbackName
    }
  } catch {
    // not on PATH
  }
  return null
}

export async function runKiCadCli(cliPath, args, options = {}) {
  const timeout = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  try {
    const { stdout, stderr } = await execFileAsync(cliPath, args, {
      cwd: options.cwd,
      timeout,
      signal: options.signal,
      maxBuffer: MAX_OUTPUT_BUFFER,
      windowsHide: true,
    })
    return { exitCode: 0, stdout: stdout.trim(), stderr: stderr.trim() }
  } catch (error) {
    if (error?.name === 'AbortError' || error?.code === 'ABORT_ERR') {
      throw error
    }
    return {
      exitCode: typeof error?.code === 'number' ? error.code : 1,
      stdout: typeof error?.stdout === 'string' ? error.stdout.trim() : '',
      stderr: typeof error?.stderr === 'string' ? error.stderr.trim() : String(error?.message || error),
    }
  }
}

export async function getKiCadVersion(cliPath, signal) {
  const res = await runKiCadCli(cliPath, ['--version'], { timeoutMs: 8_000, signal })
  return res.exitCode === 0 ? res.stdout.split(/\r?\n/)[0].trim() : null
}

function countMatches(text, regex) {
  const matches = text.match(regex)
  return matches ? matches.length : 0
}

function extractTopLevelBlocks(raw, tokenPrefix) {
  const blocks = []
  let idx = 0
  while ((idx = raw.indexOf(tokenPrefix, idx)) !== -1) {
    // Only match top-level elements indented with a single tab
    if (idx > 0 && raw[idx - 1] !== '\n') {
      idx += tokenPrefix.length
      continue
    }
    let depth = 0
    let inString = false
    let escape = false
    let end = -1
    for (let i = idx; i < raw.length; i += 1) {
      const ch = raw[i]
      if (inString) {
        if (escape) escape = false
        else if (ch === '\\') escape = true
        else if (ch === '"') inString = false
      } else if (ch === '"') {
        inString = true
      } else if (ch === '(') {
        depth += 1
      } else if (ch === ')') {
        depth -= 1
        if (depth === 0) {
          end = i + 1
          break
        }
      }
    }
    if (end === -1) break
    blocks.push(raw.slice(idx, end))
    idx = end
  }
  return blocks
}

/**
 * Lightweight zero-dependency static parser for KiCad `.kicad_pcb` S-expressions.
 */
export async function inspectPcbFile(pcbPath) {
  const absPath = resolve(pcbPath)
  const fileStat = await stat(absPath)
  const raw = await readFile(absPath, 'utf8')

  const versionMatch = /\(kicad_pcb\s+\(version\s+(\d+)\)/.exec(raw)
  const generatorMatch = /\(generator\s+"?([^"\s)]+)"?\)/.exec(raw)

  // Extract copper layers from (layers ... ) block
  const copperLayers = []
  const layersBlockMatch = /\(layers\s([\s\S]*?)\n\t\)/.exec(raw)
  if (layersBlockMatch) {
    const layerLineRe = /\(\d+\s+"([^"]+)"\s+(signal|power|mixed|jumper)\b/g
    let m
    while ((m = layerLineRe.exec(layersBlockMatch[1])) !== null) {
      copperLayers.push(m[1])
    }
  }

  // Compute exact Edge.Cuts bounding box from top-level gr_line / gr_rect / gr_arc / gr_poly blocks
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity

  const edgeBlocks = [
    ...extractTopLevelBlocks(raw, '\t(gr_line'),
    ...extractTopLevelBlocks(raw, '\t(gr_rect'),
    ...extractTopLevelBlocks(raw, '\t(gr_arc'),
    ...extractTopLevelBlocks(raw, '\t(gr_poly'),
  ].filter((block) => /\(layer\s+"Edge\.Cuts"\)/.test(block))

  for (const block of edgeBlocks) {
    const coordRe = /\((?:start|end|mid|xy)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\)/g
    let c
    while ((c = coordRe.exec(block)) !== null) {
      const x = Number(c[1])
      const y = Number(c[2])
      if (Number.isFinite(x) && Number.isFinite(y)) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }

  const widthMm = Number.isFinite(minX) && Number.isFinite(maxX) ? Number((maxX - minX).toFixed(2)) : null
  const heightMm = Number.isFinite(minY) && Number.isFinite(maxY) ? Number((maxY - minY).toFixed(2)) : null

  const footprints = countMatches(raw, /^\t\(footprint\s/gm)
  let nets = Math.max(0, countMatches(raw, /^\t\(net\s+\d+\s+"/gm) - 1) // KiCad 7/8/9 top-level net table
  if (nets === 0) {
    // KiCad 10+ stores net names inline as `(net "NAME")` without numeric IDs
    const uniqueNets = new Set()
    const inlineNetRe = /\(net\s+"([^"]+)"\)/g
    let nm
    while ((nm = inlineNetRe.exec(raw)) !== null) {
      if (nm[1]) uniqueNets.add(nm[1])
    }
    nets = uniqueNets.size
  }
  const tracks = countMatches(raw, /^\t\((?:segment|arc)\s/gm)
  const vias = countMatches(raw, /^\t\(via\s/gm)
  const zones = countMatches(raw, /^\t\(zone\s/gm)

  return {
    kind: 'pcb',
    file: absPath,
    fileName: basename(absPath),
    sizeBytes: fileStat.size,
    formatVersion: versionMatch ? versionMatch[1] : 'unknown',
    generator: generatorMatch ? generatorMatch[1] : 'unknown',
    copperLayerCount: copperLayers.length,
    copperLayers,
    boardSizeMm: widthMm !== null && heightMm !== null ? { width: widthMm, height: heightMm } : null,
    counts: {
      footprints,
      nets,
      tracks,
      vias,
      zones,
    },
  }
}

/**
 * Lightweight zero-dependency static parser for KiCad `.kicad_sch` S-expressions.
 */
export async function inspectSchematicFile(schPath) {
  const absPath = resolve(schPath)
  const fileStat = await stat(absPath)
  const raw = await readFile(absPath, 'utf8')

  const versionMatch = /\(kicad_sch\s+\(version\s+(\d+)\)/.exec(raw)
  const titleMatch = /\(title\s+"([^"]*)"\)/.exec(raw)

  // Placed symbols (top-level indented `(symbol (lib_id ...` excluding lib_symbols definitions)
  const placedSymbols = countMatches(raw, /^\t\(symbol\s*\n\t\t\(lib_id\s/gm)
    + countMatches(raw, /^\t\(symbol\s+\(lib_id\s/gm)
  const wires = countMatches(raw, /^\t\(wire\s/gm)
  const labels = countMatches(raw, /^\t\((?:label|global_label|hierarchical_label)\s/gm)
  const subSheets = countMatches(raw, /^\t\(sheet\s/gm)
  const noConnects = countMatches(raw, /^\t\(no_connect\s/gm)

  return {
    kind: 'schematic',
    file: absPath,
    fileName: basename(absPath),
    sizeBytes: fileStat.size,
    formatVersion: versionMatch ? versionMatch[1] : 'unknown',
    title: titleMatch ? titleMatch[1] : '',
    counts: {
      placedSymbols,
      wires,
      labels,
      subSheets,
      noConnects,
    },
  }
}

export async function inspectKiCadFile(filePath) {
  const ext = extname(filePath).toLowerCase()
  if (ext === '.kicad_pcb') {
    return inspectPcbFile(filePath)
  }
  if (ext === '.kicad_sch') {
    return inspectSchematicFile(filePath)
  }
  throw new Error(`Unsupported file extension "${ext}". Provide a .kicad_pcb or .kicad_sch file.`)
}

function summarizeViolations(violations, maxSamples = 15) {
  const byType = {}
  let errorCount = 0
  let warningCount = 0
  const samples = []

  for (const item of violations) {
    const sev = String(item?.severity || 'warning').toLowerCase()
    if (sev === 'error') errorCount += 1
    else if (sev === 'warning') warningCount += 1

    const type = String(item?.type || 'unknown')
    byType[type] = (byType[type] || 0) + 1

    if (samples.length < maxSamples) {
      samples.push({
        type,
        severity: sev,
        description: String(item?.description || '').slice(0, 180),
      })
    }
  }

  return {
    total: violations.length,
    errors: errorCount,
    warnings: warningCount,
    byType,
    samples,
  }
}

/**
 * Run native `kicad-cli sch erc` or `kicad-cli pcb drc` and return a structured JSON summary.
 */
export async function runKiCadCheck({ filePath, checkType, outputDir, cliPath, signal }) {
  const absFile = resolve(filePath)
  const ext = extname(absFile).toLowerCase()
  const resolvedType = checkType || (ext === '.kicad_sch' ? 'erc' : ext === '.kicad_pcb' ? 'drc' : null)

  if (!resolvedType) {
    throw new Error(`Cannot infer check type from "${ext}". Pass checkType: "erc" or "drc".`)
  }
  if (resolvedType === 'erc' && ext !== '.kicad_sch') {
    throw new Error(`ERC requires a .kicad_sch file, received "${basename(absFile)}".`)
  }
  if (resolvedType === 'drc' && ext !== '.kicad_pcb') {
    throw new Error(`DRC requires a .kicad_pcb file, received "${basename(absFile)}".`)
  }

  const kicadCli = await findKiCadCli(cliPath)
  if (!kicadCli) {
    return {
      ok: false,
      status: 'kicad_cli_not_found',
      checkType: resolvedType,
      file: absFile,
      message: 'kicad-cli was not found. Install KiCad 8/9/10 or set KICAD_CLI to the executable path.',
    }
  }

  const outDir = resolve(outputDir || join(dirname(absFile), '.dsh-hardware-reports'))
  await mkdir(outDir, { recursive: true })
  const reportFile = join(outDir, `${basename(absFile, ext)}_${resolvedType}.json`)

  const args = resolvedType === 'erc'
    ? ['sch', 'erc', '--format', 'json', '--severity-all', '--output', reportFile, absFile]
    : ['pcb', 'drc', '--format', 'json', '--severity-all', '--output', reportFile, absFile]

  const version = await getKiCadVersion(kicadCli, signal)
  const run = await runKiCadCli(kicadCli, args, { cwd: dirname(absFile), signal, timeoutMs: 90_000 })

  let reportJson
  try {
    reportJson = JSON.parse(await readFile(reportFile, 'utf8'))
  } catch {
    return {
      ok: false,
      status: 'cli_failed',
      checkType: resolvedType,
      kicadVersion: version,
      file: absFile,
      reportFile,
      exitCode: run.exitCode,
      stderr: run.stderr.slice(0, 1000),
      message: `kicad-cli ${resolvedType} did not produce a readable JSON report.`,
    }
  }

  let violations = []
  let unconnectedCount = 0

  if (resolvedType === 'erc') {
    const sheets = Array.isArray(reportJson.sheets) ? reportJson.sheets : []
    for (const sheet of sheets) {
      if (Array.isArray(sheet.violations)) {
        violations.push(...sheet.violations)
      }
    }
    if (Array.isArray(reportJson.violations)) {
      violations.push(...reportJson.violations)
    }
  } else {
    violations = Array.isArray(reportJson.violations) ? reportJson.violations : []
    unconnectedCount = Array.isArray(reportJson.unconnected_items) ? reportJson.unconnected_items.length : 0
  }

  const summary = summarizeViolations(violations)
  const passed = summary.errors === 0 && unconnectedCount === 0

  return {
    ok: true,
    passed,
    status: passed ? 'pass' : 'violations_found',
    checkType: resolvedType,
    kicadVersion: version,
    file: absFile,
    reportFile,
    unconnectedItems: unconnectedCount,
    summary,
  }
}

/**
 * Render 3D top/bottom/iso PNGs and/or copper layer SVGs via `kicad-cli`.
 */
export async function renderKiCadPreview({
  pcbPath,
  outputDir,
  views = ['top', 'bottom'],
  width = 1280,
  height = 960,
  exportLayers = false,
  cliPath,
  signal,
}) {
  const absPcb = resolve(pcbPath)
  if (extname(absPcb).toLowerCase() !== '.kicad_pcb') {
    throw new Error(`Preview rendering requires a .kicad_pcb file, received "${basename(absPcb)}".`)
  }

  const kicadCli = await findKiCadCli(cliPath)
  if (!kicadCli) {
    return {
      ok: false,
      status: 'kicad_cli_not_found',
      file: absPcb,
      outputs: [],
      message: 'kicad-cli was not found. Install KiCad 8/9/10 or set KICAD_CLI to the executable path.',
    }
  }

  const outDir = resolve(outputDir || join(dirname(absPcb), '.dsh-hardware-previews'))
  await mkdir(outDir, { recursive: true })
  const stem = basename(absPcb, '.kicad_pcb')
  const version = await getKiCadVersion(kicadCli, signal)

  const outputs = []
  const errors = []

  const safeWidth = Math.max(320, Math.min(2560, Math.round(Number(width) || 1280)))
  const safeHeight = Math.max(240, Math.min(2560, Math.round(Number(height) || 960)))

  const validViews = Array.isArray(views) && views.length > 0 ? views : ['top', 'bottom']
  for (const view of validViews) {
    const normalized = String(view).toLowerCase()
    let sideArgs
    if (normalized === 'top') {
      sideArgs = ['--side', 'top']
    } else if (normalized === 'bottom') {
      sideArgs = ['--side', 'bottom']
    } else if (normalized === 'iso') {
      sideArgs = ['--side', 'top', '--rotate', '-35,0,28']
    } else {
      continue
    }

    const outFile = join(outDir, `${stem}_3d_${normalized}.png`)
    const args = [
      'pcb',
      'render',
      '--output',
      outFile,
      '--width',
      String(safeWidth),
      '--height',
      String(safeHeight),
      '--background',
      'opaque',
      '--quality',
      'basic',
      ...sideArgs,
      absPcb,
    ]
    const res = await runKiCadCli(kicadCli, args, { cwd: dirname(absPcb), signal, timeoutMs: 120_000 })
    if (res.exitCode === 0) {
      outputs.push({ kind: `3d_${normalized}`, path: outFile })
    } else {
      errors.push({ kind: `3d_${normalized}`, stderr: res.stderr.slice(0, 400) })
    }
  }

  if (exportLayers) {
    const info = await inspectPcbFile(absPcb)
    const layersToPlot = info.copperLayers.length > 0 ? info.copperLayers : ['F.Cu', 'B.Cu']
    for (const layer of layersToPlot) {
      const slug = layer.toLowerCase().replace(/[^a-z0-9]+/g, '_')
      const outFile = join(outDir, `${stem}_layer_${slug}.svg`)
      const args = [
        'pcb',
        'export',
        'svg',
        '--output',
        outFile,
        '--layers',
        `${layer},Edge.Cuts`,
        '--exclude-drawing-sheet',
        '--page-size-mode',
        '2',
        absPcb,
      ]
      const res = await runKiCadCli(kicadCli, args, { cwd: dirname(absPcb), signal, timeoutMs: 60_000 })
      if (res.exitCode === 0) {
        outputs.push({ kind: `svg_${layer}`, path: outFile })
      } else {
        errors.push({ kind: `svg_${layer}`, stderr: res.stderr.slice(0, 400) })
      }
    }
  }

  return {
    ok: outputs.length > 0,
    status: outputs.length > 0 ? (errors.length === 0 ? 'rendered' : 'partial') : 'failed',
    kicadVersion: version,
    file: absPcb,
    outputDir: outDir,
    outputs,
    errors,
  }
}
