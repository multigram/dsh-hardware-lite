import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  findKiCadCli,
  inspectKiCadFile,
  isAllowedKiCadCliBasename,
  renderKiCadPreview,
  runKiCadCheck,
  verifyKiCadCliPath,
} from '../lib/kicad.js'
import { parseSkillFrontmatter, registerBundledSkills } from '../lib/skill-provider.js'

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')

async function testManifestAndStoreContract() {
  const pkg = JSON.parse(await readFile(join(rootDir, 'package.json'), 'utf8'))
  const patchRaw = await readFile(join(rootDir, 'cordis.patch.yml'), 'utf8')
  const iconStat = await stat(join(rootDir, pkg.icon))

  assert.equal(pkg.name, 'dsh-hardware-lite')
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml')
  assert.ok(pkg.keywords.includes('dsh-plugin'), 'keywords must include dsh-plugin')
  assert.ok(pkg.keywords.includes('deepseek-harness'), 'keywords must include deepseek-harness')
  assert.ok(iconStat.size > 0 && iconStat.size <= 256 * 1024, 'icon must be <= 256 KiB')
  assert.equal(pkg.dsh?.compatibility?.dshReleases?.['0.2.2-rc.5'], 'compatible')

  // DSH Store pre-check rule: `id: <pkgName>` must have NO trailing inline comment!
  const idLineRe = new RegExp(`^\\s*-\\s*id:\\s*${pkg.name}\\r?$`, 'm')
  assert.match(patchRaw, idLineRe, 'cordis.patch.yml id line must match package name with no inline comment')
  console.log('[PASS] Manifest & DSH Store contract validated')
}

async function testSkillProvider() {
  const registeredProviders = []
  const mockCtx = {
    logger: { warn: (...args) => console.warn('[mock warn]', ...args) },
    skills: {
      registerProvider(factory) {
        const provider = factory({ invalidate() {} })
        registeredProviders.push(provider)
        return () => {}
      },
    },
  }

  registerBundledSkills(mockCtx)
  assert.equal(registeredProviders.length, 1)

  const provider = registeredProviders[0]
  const discovery = await provider.list({})
  assert.equal(discovery.complete, true)
  assert.equal(discovery.candidates.length, 1)
  assert.equal(discovery.candidates[0].name, 'hardware-design-lite')
  assert.equal(discovery.candidates[0].rank, 600)

  const loaded = await provider.get(discovery.candidates[0], {})
  assert.ok(loaded && loaded.content.includes('Step 1') && loaded.content.includes('hw_run_checks'))

  // Sanity test frontmatter parser directly
  const parsed = parseSkillFrontmatter('---\nname: x\ndescription: "hello"\n---\nbody', 'inline')
  assert.equal(parsed.description, 'hello')
  assert.equal(parsed.content, 'body')
  console.log('[PASS] Bundled skill provider discovery & load validated')
}

async function testKiCadIntegration() {
  const cli = await findKiCadCli()
  console.log(`[INFO] Detected kicad-cli: ${cli || 'NOT INSTALLED'}`)

  const samplePcb = process.env.TEST_PCB_PATH
  if (!samplePcb) {
    console.log('[SKIP] Set TEST_PCB_PATH to run live KiCad inspect/DRC/render smoke test')
    return
  }

  const info = await inspectKiCadFile(samplePcb)
  assert.equal(info.kind, 'pcb')
  assert.ok(info.counts.footprints > 0, 'expected footprints > 0')
  console.log(`[PASS] inspectKiCadFile: ${info.fileName} (${info.boardSizeMm?.width}x${info.boardSizeMm?.height}mm, ${info.copperLayerCount}L, ${info.counts.footprints} footprints, ${info.counts.tracks} tracks)`)

  if (cli) {
    const tmpOut = process.env.TEST_OUT_DIR || join(rootDir, '.tmp-smoke')
    const drc = await runKiCadCheck({ filePath: samplePcb, checkType: 'drc', outputDir: tmpOut })
    assert.equal(drc.ok, true, `DRC failed: ${drc.message || drc.stderr}`)
    console.log(`[PASS] runKiCadCheck (DRC): errors=${drc.summary.errors}, warnings=${drc.summary.warnings}, unconnected=${drc.unconnectedItems}`)

    const render = await renderKiCadPreview({
      pcbPath: samplePcb,
      outputDir: tmpOut,
      views: ['top'],
      width: 640,
      height: 480,
      exportLayers: false,
    })
    assert.equal(render.ok, true, '3D render failed')
    console.log(`[PASS] renderKiCadPreview: ${render.outputs.map((o) => o.path).join(', ')}`)
  }
}

async function testExecutableSecurityBoundary() {
  // 1. Model tool parameters must never expose arbitrary executable path override
  const indexSrc = await readFile(join(rootDir, 'index.js'), 'utf8')
  assert.doesNotMatch(indexSrc, /args\.kicadCliPath/, 'Tool execute must never read executable path from LLM args')

  // 2. Non-kicad-cli executables must always be rejected
  assert.equal(isAllowedKiCadCliBasename('C:\\Windows\\System32\\cmd.exe'), false)
  assert.equal(isAllowedKiCadCliBasename('/bin/sh'), false)
  assert.equal(isAllowedKiCadCliBasename('powershell.exe'), false)
  assert.equal(await verifyKiCadCliPath('C:\\Windows\\System32\\cmd.exe'), null)
  assert.equal(await verifyKiCadCliPath('/bin/sh'), null)
  assert.equal(await verifyKiCadCliPath('kicad-cli.exe'), null, 'Relative paths must be rejected by verifyKiCadCliPath')

  const expectedValid = process.platform === 'win32'
    ? 'C:\\Program Files\\KiCad\\10.0\\bin\\kicad-cli.exe'
    : '/usr/bin/kicad-cli'
  assert.equal(isAllowedKiCadCliBasename(expectedValid), true)

  console.log('[PASS] Executable security boundary validated')
}

await testManifestAndStoreContract()
await testExecutableSecurityBoundary()
await testSkillProvider()
await testKiCadIntegration()
console.log('[ALL SMOKE TESTS PASSED]')
