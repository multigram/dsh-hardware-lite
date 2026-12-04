# dsh-hardware-lite

[中文文档](README_zh.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![DSH Plugin](https://img.shields.io/badge/DSH-Plugin-0EA5E9)](https://github.com/deepseek-ai/deepseek-harness)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-22C55E)](package.json)

**Turn DeepSeek Harness (DSH) into a KiCad hardware design & verification assistant in one click.**

`dsh-hardware-lite` is a free, open-source, zero-dependency DeepSeek Harness plugin that bundles:

1. **Built-in Lite Skill (`hardware-design-lite`)** — automatically registered into DSH's skill registry (`ctx.skills`), enforcing a beginner-friendly 5-step hardware engineering loop (requirements/pin budget → schematic + ERC gate → layout → DRC gate → 3D & copper visual inspection).
2. **3 Native KiCad Agent Tools (`ctx.tools`)** — cross-platform auto-detection of KiCad 8 / 9 / 10 `kicad-cli` (Windows, macOS, Linux):
   - `hw_inspect_kicad` — instant static summary of `.kicad_pcb` or `.kicad_sch` (board dimensions in mm, copper layers, footprint/symbol counts, nets, tracks, vias, zones).
   - `hw_run_checks` — runs native `kicad-cli sch erc` or `kicad-cli pcb drc` and returns a clean pass/fail summary, violation breakdown by category, and sample items.
   - `hw_render_preview` — renders 3D PNG views (`top`, `bottom`, `iso`) and optional per-layer copper SVGs so you and the AI can visually inspect the board before fabrication.

---

## Install

### Option 1 — DSH Desktop / Web UI (Plugins Page)
Open **Plugins → Add plugin**, enter `dsh-hardware-lite`, click **Install**, then enable and restart DSH.

### Option 2 — DSH CLI (npm)
```sh
dsh plugin --profile web add dsh-hardware-lite
```

### Option 3 — Install directly from GitHub (no build step required!)
Because `dsh-hardware-lite` ships pure ESM JavaScript with zero runtime dependencies:
```sh
dsh plugin --profile web add github:multigram/dsh-hardware-lite
```

### Prerequisites & Custom KiCad Path
- **DeepSeek Harness** `0.2.x` (`0.2.0-rc.2` / `0.2.1-rc.2` / `0.2.2-rc.5` / `0.2.3-alpha.3`)
- **KiCad 8 / 9 / 10** installed locally for `hw_run_checks` and `hw_render_preview`. `hw_inspect_kicad` and the bundled `hardware-design-lite` Skill work even without KiCad installed.
- **Security**: The model can never choose an arbitrary executable path. If KiCad is installed in a non-standard directory, configure `kicadCliPath` in your profile's `cordis.patch.yml` (or set the `KICAD_CLI` environment variable); only verified `kicad-cli` / `kicad-cli.exe` binaries are accepted:
  ```yaml
  - id: dsh-hardware-lite
    config:
      kicadCliPath: "C:\\Program Files\\KiCad\\10.0\\bin\\kicad-cli.exe"
  ```

---

## Quick Try

Once installed, open any KiCad project folder in DeepSeek Harness and try asking:

- `"Use hardware-design-lite to inspect this .kicad_pcb and run DRC."`
- `"Run ERC on my schematic and explain every error in plain language."`
- `"Render 3D top/bottom/iso previews and export copper layer SVGs so we can check silkscreen and layout."`
- `"Help me design a 3-key USB-C macro pad in KiCad step by step using hardware-design-lite."`

---

## Example Output (Real 4-Layer KiCad 10 Board)

```markdown
### KiCad PCB Summary: `foc_controller_gd32.kicad_pcb`
- **Board Size**: 100 × 76 mm
- **Copper Layers**: 4 (F.Cu, In1.Cu, In2.Cu, B.Cu)
- **Footprints**: 230
- **Nets**: 150
- **Tracks / Arcs**: 2138
- **Vias**: 621
- **Copper Zones**: 11
- **File Size**: 4234.9 KB (KiCad format 20260206)
```

---

## Lite (Free Open-Source) vs Full (`hardware-design-to-order`)

| Capability | `dsh-hardware-lite` (Free / MIT) | `hardware-design-to-order` (Full Pro Skill) |
| --- | :---: | :---: |
| Starter hardware workflow Skill | 5-step starter guide (`3.7 KB`) | Full production engineering playbook (`220+ KB`, 14 reference manuals) |
| Static `.kicad_pcb` / `.kicad_sch` summary | Yes (KiCad 7/8/9/10) | Yes + deep architecture & BOM/footprint auditing |
| Native KiCad CLI ERC & DRC checks | Yes | Yes + phase-gated zero-violation loops |
| 3D PNG & copper layer SVG preview | Yes | Yes + silkscreen, assembly & dense-copper QA |
| Deep PCB placement, routing cleanup & via stitching | — | Yes (`pcb-design`, `pcb-routing`, `pcb-routing-cleanup`) |
| Risk-triggered simulation & engineering verification | — | Yes (`simulation`, `pcb-checks`, `lessons`) |
| Costing, sourcing & fab-ready manufacturing orders | — | Yes (`costing`, `manufacturing-order`, `tool-adapters`) |

For the full production-grade **`hardware-design-to-order` Pro Skill** (proven end-to-end on real 4-layer wireless & FOC motor-control boards) or 1-on-1 hardware/AI workflow support, visit **[@multigram on Afdian](https://afdian.com/a/multigram)** or follow **@multigram** on Xiaohongshu / GitHub.

---

## License

[MIT](LICENSE)
