# dsh-hardware-lite

[English](README.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![DSH Plugin](https://img.shields.io/badge/DSH-Plugin-0EA5E9)](https://github.com/deepseek-ai/deepseek-harness)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-22C55E)](package.json)

**一键把 DeepSeek Harness（DSH）变成你的 KiCad 硬件设计 & 体检助手（免费开源 / 零依赖）。**

普通 AI 画电路板经常瞎猜引脚、漏接地、走线翻车。`dsh-hardware-lite` 是专为 DeepSeek Harness 打造的轻量级免费入门插件，装完自动内置：

1. **内置 Lite 硬件设计 Skill（`hardware-design-lite`）**：通过 DSH 官方 `ctx.skills` 自动注册，装完即用，强制 AI 按 **5 步防翻车流程**工作（先定需求与引脚表 → 原理图 + ERC 零错门禁 → PCB 布局布线 → DRC 零错零飞线门禁 → 3D 渲染与铜层核验）。
2. **3 个原生 KiCad CLI Agent 工具（`ctx.tools`）**：自动识别 Windows / macOS / Linux 本机 KiCad 8 / 9 / 10：
   - `hw_inspect_kicad`：不开 KiCad 界面，秒级体检 `.kicad_pcb` / `.kicad_sch`（尺寸、铜层数、器件/符号数、网络数、走线、过孔、铺铜统计）。
   - `hw_run_checks`：一键调用官方 `kicad-cli sch erc` / `kicad-cli pcb drc`，输出结构化红绿灯报告与分类报错明细。
   - `hw_render_preview`：一键渲染 3D 正面/背面/斜视图 PNG，并可选导出逐层铜皮 SVG，让 AI 和你直接“看图验收”。

---

## 安装方式

### 方式一：DSH 桌面端 / Web 端「插件管理」一键安装
打开 **插件 → 添加插件**，输入 `dsh-hardware-lite`，点击安装并启用，重启 DSH 即可生效。

### 方式二：DSH CLI（npm）
```sh
dsh plugin --profile web add dsh-hardware-lite
```

### 方式三：直接从 GitHub 安装（纯 ESM 零构建，免编译！）
```sh
dsh plugin --profile web add github:multigram/dsh-hardware-lite
```

### 环境要求与自定义 KiCad 路径
- **DeepSeek Harness** `0.2.x`（已验证兼容 `0.2.2-rc.5` / `0.2.3-alpha.3`）
- 本机安装 **KiCad 8 / 9 / 10** 即可启用 `hw_run_checks` 和 `hw_render_preview`。即使未安装 KiCad，`hw_inspect_kicad` 和 `hardware-design-lite` Skill 也可直接使用。
- **安全边界**：工具入参**不允许模型指定本机可执行程序路径**，自动探测仅限标准 KiCad 安装目录与合法 `kicad-cli` / `kicad-cli.exe` 二进制。如 KiCad 安装在自定义目录，可在用户 profile 的 `cordis.patch.yml` 中显式配置（或设置环境变量 `KICAD_CLI`）：
  ```yaml
  - id: dsh-hardware-lite
    config:
      kicadCliPath: "C:\\Program Files\\KiCad\\10.0\\bin\\kicad-cli.exe"
  ```

---

## 装完怎么玩？

在 DSH 中打开任意 KiCad 项目目录，直接发一句人话：

- 「用 `hardware-design-lite` 体检一下这块 `.kicad_pcb`，顺便跑个 DRC 告诉我有哪些坑」
- 「帮我检查这份原理图的 ERC，用大白话告诉我每个报错怎么改」
- 「把这块板子的 3D 正反面和每层铜皮渲染出来，看看丝印和接口有没有打架」
- 「按 `hardware-design-lite` 流程，带我从零设计一块 USB-C 三键小键盘电路板」

---

## 实测输出示例（4 层 KiCad 10 FOC 驱动板）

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

## Lite 免费开源版 vs 完整生产级 Skill 对比

| 能力 | `dsh-hardware-lite`（免费开源 / MIT） | `hardware-design-to-order`（完整量产版 Skill） |
| --- | :---: | :---: |
| 硬件设计工作流知识库 | 5 步入门防错骨架（`3.7 KB`） | **220+ KB / 14 份深度工程手册**（47 轮实战迭代） |
| `.kicad_pcb` / `.kicad_sch` 秒级结构体检 | 支持（兼容 KiCad 7/8/9/10） | 支持 + 深度架构/封装/网络核验 |
| 原生 KiCad CLI ERC / DRC 校验 | 支持 | 支持 + 阶段门禁零报错闭环 |
| 3D 正反面/斜视图 + 逐层铜皮导出 | 支持 | 支持 + 丝印、装配与密集铜皮质检 |
| 深度 PCB 布局、布线整理与过孔缝合规范 | — | 支持（布局/布线/收尾清理专有手册） |
| 按风险触发的仿真分析与实战避坑库 | — | 支持（仿真验证 + 47 版踩坑教训库） |
| 成本控制、器件供货替代与嘉立创量产下单包 | — | 支持（完整首板交付与 SMT 装配规范） |

如果你需要从想法到**可直接发厂量产（4 层无线板、工业级 FOC 电机驱动板、零人工干预闭环）**的完整生产级 Skill **`hardware-design-to-order` Pro**，或 1v1 硬件/AI 工作流调通支持，欢迎访问 **[@multigram 爱发电主页](https://afdian.com/a/multigram)** 或在 **小红书搜索 `@multigram`** 获取。

---

## 开源协议

[MIT](LICENSE)
