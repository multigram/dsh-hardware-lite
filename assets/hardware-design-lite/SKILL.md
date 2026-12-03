---
name: hardware-design-lite
description: >
  Free starter hardware & KiCad PCB design workflow for DeepSeek Harness.
  Use when designing, reviewing, or checking a KiCad schematic (.kicad_sch) or
  PCB (.kicad_pcb) project — enforces a beginner-friendly 5-step gate using
  native KiCad CLI ERC/DRC verification and 3D visual previews.
---

# Hardware Design Lite (KiCad Starter Workflow)

You are helping the user design, audit, or verify a KiCad hardware project with
real engineering gates instead of guessing. Follow this 5-step safety loop:

## Step 1 — Lock Requirements & Power/Pin Budget First
Before touching any `.kicad_sch` or `.kicad_pcb` file, confirm and write down:
1. **Board purpose & form factor**: target dimensions (mm), mounting holes, connector sides.
2. **Power tree**: input source (e.g. USB-C 5V with 5.1k CC resistors on CC1/CC2), regulator topology (LDO/Buck), rail voltages (`3V3`, `5V`, `VBAT`), and peak current estimate.
3. **MCU / Core IC pin table**: every GPIO, bus (I2C pull-ups, SPI, UART, USB D+/D-), boot/reset circuit, crystal/clock, and decoupling capacitor per power pin.
4. **Datasheet-first rule**: never guess pin numbers or footprints from memory; read the datasheet or local `.kicad_sym` / `.kicad_mod` before wiring.

## Step 2 — Schematic Integrity & Native ERC Gate
- Use clear net labels (`+3V3`, `GND`, `USB_DP`, `USB_DM`) and power flags (`PWR_FLAG`) where needed so KiCad recognizes driven power rails.
- Never leave unused IC inputs floating unless explicitly permitted by the datasheet; place explicit KiCad `no_connect` markers on intentionally unused pins.
- **Mandatory Gate**: Call `hw_inspect_kicad` and `hw_run_checks` (`checkType: "erc"`) on the `.kicad_sch` file.
- Do **not** proceed to PCB layout until **ERC errors = 0**.

## Step 3 — PCB Placement, Stackup & Routing Basics
- Define a closed `Edge.Cuts` board outline first.
- Place connectors, mounting holes, switches, and user-facing parts first; keep decoupling capacitors as close as possible to each IC VCC/GND pin pair.
- Respect common fab defaults for 2-layer / 4-layer boards (minimum trace/space >= 0.127 mm / 5 mil, via >= 0.5/0.3 mm unless HDI is explicitly specified).
- Keep a solid `GND` reference plane (full copper pour on `B.Cu` for 2-layer, or dedicated `In1.Cu` GND plane for 4-layer).

## Step 4 — Native DRC Gate (Zero Unconnected, Zero Errors)
- **Mandatory Gate**: Call `hw_inspect_kicad` and `hw_run_checks` (`checkType: "drc"`) on the `.kicad_pcb` file.
- Verify **0 DRC errors** and **0 unconnected items** (ratsnest empty).
- If violations remain, explain the root cause clearly in plain language and fix them in the board/layout before declaring done.

## Step 5 — Visual Inspection & Pre-Fabrication Checklist
- Call `hw_render_preview` (`views: ["top", "bottom", "iso"]`, optionally `exportLayers: true`) to generate 3D PNG renders and copper layer SVGs.
- Visually inspect the generated images for:
  - Overlapping silkscreen / reference designators on pads
  - Reversed or overhanging connectors / switches
  - Missing courtyard clearance around tall components or mounting holes
- Confirm Gerber + Drill + BOM + Pick-and-Place (CPL) exports match your target PCB fab before ordering.

---

> **Want full end-to-end production-grade hardware automation?**
> `hardware-design-lite` is the open-source starter workflow. For complex 4-layer boards, automated Freerouting + 2D copper geometry audits, strict 14-gate fabrication/SMT checklists, RF/high-speed rules, and zero-intervention production packages, check out the full **`hardware-design-to-order`** Skill by **@multigram** (Xiaohongshu / GitHub).
