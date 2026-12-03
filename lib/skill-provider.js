import { readFile } from 'node:fs/promises'
import { isAbsolute, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

// Matches BUNDLED_SKILL_RANK in @deepseek-ai/dsh-skill (600) so no hard runtime import is required.
const BUNDLED_SKILL_RANK = 600
const PROVIDER_NAME = 'dsh-hardware-lite'
const SKILL_NAMES = ['hardware-design-lite']

/**
 * Minimal YAML frontmatter parser for `name` and `description` keys (zero external dependencies).
 */
export function parseSkillFrontmatter(raw, filePath) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(raw)
  if (!match) {
    throw new Error(`${PROVIDER_NAME}: ${filePath} is missing YAML frontmatter`)
  }
  const header = match[1]
  const body = raw.slice(match[0].length).trim()

  let description = ''
  const lines = header.split(/\r?\n/)
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const descMatch = /^description:\s*(.*)$/.exec(line)
    if (!descMatch) continue

    const rest = descMatch[1].trim()
    if (rest === '>' || rest === '|' || rest === '>-' || rest === '|-') {
      const folded = []
      for (let j = i + 1; j < lines.length; j += 1) {
        if (/^\s+/.test(lines[j])) {
          folded.push(lines[j].trim())
        } else {
          break
        }
      }
      description = folded.join(' ').trim()
    } else {
      description = rest.replace(/^['"]|['"]$/g, '').trim()
    }
    break
  }

  if (!description) {
    throw new Error(`${PROVIDER_NAME}: ${filePath} has no description in frontmatter`)
  }

  return { description, content: body }
}

function isPersistentFsError(error) {
  const code = error && typeof error === 'object' ? error.code : undefined
  return code === 'ENOENT' || code === 'ENOTDIR'
}

export function registerBundledSkills(ctx, options = {}) {
  const assetRoot = options.assetRoot ?? fileURLToPath(new URL('../assets/', import.meta.url))
  if (!isAbsolute(assetRoot)) {
    throw new Error(`${PROVIDER_NAME}: assetRoot must be an absolute directory`)
  }

  const reportedFailures = new Map()

  async function readSkill(skillName, signal) {
    const skillPath = join(assetRoot, skillName, 'SKILL.md')
    let raw
    try {
      raw = await readFile(skillPath, { encoding: 'utf8', signal })
    } catch (error) {
      if (signal?.aborted) throw error
      return reportFailure(skillName, error, isPersistentFsError(error))
    }

    try {
      const parsed = parseSkillFrontmatter(raw, skillPath)
      reportedFailures.delete(skillName)
      return { kind: 'loaded', ...parsed }
    } catch (error) {
      return reportFailure(skillName, error, true)
    }
  }

  function reportFailure(skillName, error, persistent) {
    const message = String(error)
    if (reportedFailures.get(skillName) !== message) {
      reportedFailures.set(skillName, message)
      ctx.logger?.warn?.(`${PROVIDER_NAME}: skill "${skillName}" unavailable: ${message}`)
    }
    return { kind: 'failed', error, persistent }
  }

  return ctx.skills.registerProvider((control) => ({
    name: PROVIDER_NAME,
    async list(lookupOptions = {}) {
      const reads = await Promise.all(
        SKILL_NAMES.map(async (skillName) => ({
          skillName,
          read: await readSkill(skillName, lookupOptions.signal),
        })),
      )

      const candidates = []
      for (const { skillName, read } of reads) {
        if (read.kind === 'failed') continue
        const directory = join(assetRoot, skillName)
        candidates.push({
          name: skillName,
          description: read.description,
          invocation: { modelInvocable: true, userInvocable: true },
          provider: PROVIDER_NAME,
          source: 'bundled',
          rank: BUNDLED_SKILL_RANK,
          resourceBase: { kind: 'directory', path: directory.split(sep).join('/') },
          locator: join(directory, 'SKILL.md'),
        })
      }

      return {
        candidates,
        complete: reads.every(({ read }) => read.kind === 'loaded' || read.persistent),
      }
    },
    async get(candidate, lookupOptions = {}) {
      const { rank: _rank, locator: _locator, ...summary } = candidate
      const read = await readSkill(candidate.name, lookupOptions.signal)
      if (read.kind === 'failed') {
        if (!read.persistent) throw read.error
        control?.invalidate?.()
        return undefined
      }
      return { ...summary, content: read.content }
    },
  }))
}
