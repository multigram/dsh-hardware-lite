import Schema from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { inspectKiCadFile, renderKiCadPreview, runKiCadCheck } from './lib/kicad.js'
import { registerBundledSkills } from './lib/skill-provider.js'

export const name = 'dsh-hardware-lite'
export const inject = []

export const Config = Schema.object({
  kicadCliPath: Schema.string().description(
    'Optional absolute path to a verified KiCad kicad-cli executable (must end with kicad-cli or kicad-cli.exe). Leave empty for automatic KiCad 8/9/10 detection.',
  ),
})

function formatInspectMarkdown(info) {
  if (info.kind === 'pcb') {
    const sizeText = info.boardSizeMm
      ? `${info.boardSizeMm.width} × ${info.boardSizeMm.height} mm`
      : 'Not detected (check Edge.Cuts)'
    const layersText = info.copperLayers.length > 0
      ? `${info.copperLayerCount} (${info.copperLayers.join(', ')})`
      : String(info.copperLayerCount)
    return [
      `### KiCad PCB Summary: \`${info.fileName}\``,
      `- **Board Size**: ${sizeText}`,
      `- **Copper Layers**: ${layersText}`,
      `- **Footprints**: ${info.counts.footprints}`,
      `- **Nets**: ${info.counts.nets}`,
      `- **Tracks / Arcs**: ${info.counts.tracks}`,
      `- **Vias**: ${info.counts.vias}`,
      `- **Copper Zones**: ${info.counts.zones}`,
      `- **File Size**: ${(info.sizeBytes / 1024).toFixed(1)} KB (KiCad format ${info.formatVersion})`,
    ].join('\n')
  }

  return [
    `### KiCad Schematic Summary: \`${info.fileName}\``,
    info.title ? `- **Title**: ${info.title}` : null,
    `- **Placed Symbols**: ${info.counts.placedSymbols}`,
    `- **Wires**: ${info.counts.wires}`,
    `- **Net Labels**: ${info.counts.labels}`,
    `- **Sub-sheets**: ${info.counts.subSheets}`,
    `- **No-Connect Flags**: ${info.counts.noConnects}`,
    `- **File Size**: ${(info.sizeBytes / 1024).toFixed(1)} KB (KiCad format ${info.formatVersion})`,
  ]
    .filter(Boolean)
    .join('\n')
}

function formatCheckMarkdown(result) {
  if (!result.ok) {
    return [
      `### KiCad ${result.checkType.toUpperCase()} Check — Unable to Run`,
      `- **Status**: \`${result.status}\``,
      `- **Detail**: ${result.message}`,
      result.stderr ? `- **stderr**: \`${result.stderr}\`` : null,
    ]
      .filter(Boolean)
      .join('\n')
  }

  const badge = result.passed ? 'PASS (0 errors, 0 unconnected)' : 'ISSUES FOUND'
  const lines = [
    `### KiCad ${result.checkType.toUpperCase()} Report: ${badge}`,
    `- **KiCad CLI**: ${result.kicadVersion || 'detected'}`,
    `- **Errors**: ${result.summary.errors} | **Warnings**: ${result.summary.warnings} | **Unconnected**: ${result.unconnectedItems}`,
    `- **JSON Report**: \`${result.reportFile}\``,
  ]

  const topTypes = Object.entries(result.summary.byType)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
  if (topTypes.length > 0) {
    lines.push('- **Top Categories**: ' + topTypes.map(([k, v]) => `\`${k}\` (${v})`).join(', '))
  }
  if (result.summary.samples.length > 0) {
    lines.push('', '**Sample Findings (first 8):**')
    for (const s of result.summary.samples.slice(0, 8)) {
      lines.push(`- [${s.severity.toUpperCase()}] \`${s.type}\`: ${s.description}`)
    }
  }
  if (!result.passed) {
    lines.push(
      '',
      '_Tip: Need full production-grade multi-layer layout/routing cleanup and fab-ready order workflows? See `hardware-design-to-order` Pro by `@multigram` (https://afdian.com/a/multigram)._',
    )
  }
  return lines.join('\n')
}

function formatRenderMarkdown(result) {
  if (!result.ok) {
    return [
      '### KiCad Preview Render — Failed',
      `- **Status**: \`${result.status}\``,
      `- **Detail**: ${result.message || 'Check KiCad CLI output.'}`,
    ].join('\n')
  }

  const lines = [
    `### KiCad Visual Preview Generated (${result.outputs.length} files)`,
    `- **KiCad CLI**: ${result.kicadVersion || 'detected'}`,
    `- **Output Directory**: \`${result.outputDir}\``,
    ...result.outputs.map((o) => `- \`${o.kind}\`: \`${o.path}\``),
  ]
  if (result.errors.length > 0) {
    lines.push('', '**Partial Errors:**')
    for (const err of result.errors) {
      lines.push(`- \`${err.kind}\`: ${err.stderr}`)
    }
  }
  return lines.join('\n')
}

function registerKiCadTools(ctx, config) {
  const configuredCliPath = typeof config?.kicadCliPath === 'string' && config.kicadCliPath.trim()
    ? config.kicadCliPath.trim()
    : undefined

  ctx.tools.register(
    defineTool({
      name: 'hw_inspect_kicad',
      description:
        'Inspect a KiCad .kicad_pcb or .kicad_sch file without opening KiCad GUI. Returns board dimensions (mm), copper layers, footprint/symbol count, net count, tracks, vias, and copper zones.',
      parameters: {
        filePath: {
          type: 'string',
          required: true,
          description: 'Absolute or workspace-relative path to a .kicad_pcb or .kicad_sch file.',
        },
      },
      output: {
        schema: { type: 'object', additionalProperties: true },
        render: (_args, value) => [{ type: 'text', text: formatInspectMarkdown(value) }],
      },
      async execute(args) {
        return inspectKiCadFile(args.filePath)
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'hw_run_checks',
      description:
        'Run official KiCad CLI electrical/design rule checks (ERC on .kicad_sch or DRC on .kicad_pcb) and return a structured pass/fail report with violation counts and samples.',
      parameters: {
        filePath: {
          type: 'string',
          required: true,
          description: 'Path to a .kicad_sch (for ERC) or .kicad_pcb (for DRC) file.',
        },
        checkType: {
          type: 'string',
          description: 'Optional override: "erc" or "drc". Inferred automatically from file extension if omitted.',
        },
        outputDir: {
          type: 'string',
          description: 'Optional directory to save the raw JSON ERC/DRC report.',
        },
      },
      output: {
        schema: { type: 'object', additionalProperties: true },
        render: (_args, value) => [{ type: 'text', text: formatCheckMarkdown(value) }],
      },
      async execute(args, exec) {
        return runKiCadCheck({
          filePath: args.filePath,
          checkType: args.checkType,
          outputDir: args.outputDir,
          cliPath: configuredCliPath,
          signal: exec?.signal,
        })
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'hw_render_preview',
      description:
        'Render 3D PNG previews (top, bottom, iso) and optional per-layer copper SVGs of a .kicad_pcb file via KiCad CLI so the board can be visually inspected before fabrication.',
      parameters: {
        pcbPath: {
          type: 'string',
          required: true,
          description: 'Path to the .kicad_pcb file.',
        },
        outputDir: {
          type: 'string',
          description: 'Optional directory to save rendered PNG/SVG files.',
        },
        views: {
          type: 'array',
          items: { type: 'string' },
          description: '3D camera angles to render: any subset of ["top", "bottom", "iso"]. Defaults to ["top", "bottom"].',
        },
        width: {
          type: 'number',
          description: 'Image width in pixels (320-2560, default 1280).',
        },
        height: {
          type: 'number',
          description: 'Image height in pixels (240-2560, default 960).',
        },
        exportLayers: {
          type: 'boolean',
          description: 'If true, also export each copper layer + Edge.Cuts as SVG files.',
        },
      },
      output: {
        schema: { type: 'object', additionalProperties: true },
        render: (_args, value) => [{ type: 'text', text: formatRenderMarkdown(value) }],
      },
      async execute(args, exec) {
        return renderKiCadPreview({
          pcbPath: args.pcbPath,
          outputDir: args.outputDir,
          views: args.views,
          width: args.width,
          height: args.height,
          exportLayers: Boolean(args.exportLayers),
          cliPath: configuredCliPath,
          signal: exec?.signal,
        })
      },
    }),
  )
}

export function apply(ctx, config = {}) {
  ctx.inject(['tools'], (toolCtx) => {
    registerKiCadTools(toolCtx, config)
  })

  ctx.inject(['skills'], (skillCtx) => {
    registerBundledSkills(skillCtx)
  })
}
