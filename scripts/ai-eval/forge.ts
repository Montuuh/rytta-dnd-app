// RYT-192 Forge eval (ADR 062). Run it in the local app signed in as the DM of a PRE campaign with
// the Forge enabled, against ai-pre (PRE spend, never production):
//   const m = await import('/scripts/ai-eval/forge.ts'); await m.runForgeEval('<campaign id>')
// It asks for 30 creatures across CR 1 to 10 and three roles, checks each one with the app's own
// validators, computes its CR from its numbers as the bestiary does, and, like the app, sends one
// correction with Rytta's numbers when the computed CR misses the request by more than one.
// Target: every creature within one CR of the request after that correction. About 4 USD a run.
import bestiaryIndex from '../../tests/fixtures/srd/bestiary/index.json'
import { checkProposal } from '../../src/features/ai-import/domain/entries'
import { checkCr, crCorrection } from '../../src/features/ai-forge/domain/forge'
import { callForge } from '../../src/features/ai-forge/data/repository'
import type { Baseline, StatBlock } from '../../src/features/bestiary'

const concepts = [
  'Un no-muerto de pantano que arrastra a sus presas bajo el agua',
  'Un lobo de escarcha que caza en manada por la tundra',
  'Una hechicera goblin que domina el fuego',
  'Un gólem de chatarra construido por un inventor loco',
  'Un sacerdote de un culto subterráneo',
  'Una araña gigante de las cavernas de cristal',
  'Un caballero espectral que guarda un puente',
  'Un druida corrompido por la podredumbre del bosque',
  'Un elemental de arena del desierto',
  'Un capitán pirata maldito',
] as const
const roles = ['brute', 'skirmisher', 'spellcaster'] as const

export type ForgeCase = { request: string; cr: string; role: string }

/** 30 cases: each concept at three CRs, roles in turn. */
export function cases(): ForgeCase[] {
  return concepts.flatMap((request, at) =>
    [0, 1, 2].map((step) => ({
      request,
      cr: String(((at + step * 3) % 10) + 1),
      role: roles[(at + step) % roles.length]!,
    })),
  )
}

export async function runForgeEval(campaignId: string, limit = 30) {
  const baselines = (bestiaryIndex as { baselines: Baseline[] }).baselines
  const rows: Record<string, unknown>[] = []
  let cost = 0
  for (const item of cases().slice(0, limit)) {
    const input = {
      kind: 'creature',
      target: 'campaign' as const,
      language: 'es' as const,
      request: item.request,
      fields: { cr: item.cr, role: item.role },
    }
    const started = Date.now()
    try {
      const first = await callForge({
        requestId: crypto.randomUUID(),
        campaignId,
        input,
        signal: new AbortController().signal,
      })
      cost += first.costUsd
      let entry = checkProposal(
        (first.result as { entries: unknown[] }).entries[0],
        'campaign',
        'es',
      )
      if (!entry.ok) {
        rows.push({ ...item, valid: false, problem: entry.problem })
        continue
      }
      let block = entry.entry.data.es as StatBlock
      let check = checkCr(block, item.cr, baselines)
      const before = check
      if (check.off) {
        const fixed = await callForge({
          requestId: crypto.randomUUID(),
          campaignId,
          input: { ...input, previous: entry.entry, change: crCorrection(check, block, baselines) },
          signal: new AbortController().signal,
        })
        cost += fixed.costUsd
        entry = checkProposal((fixed.result as { entries: unknown[] }).entries[0], 'campaign', 'es')
        if (entry.ok) {
          block = entry.entry.data.es as StatBlock
          check = checkCr(block, item.cr, baselines)
        }
      }
      rows.push({
        ...item,
        valid: entry.ok,
        firstBand: `${before.low}-${before.high}`,
        band: `${check.low}-${check.high}`,
        corrected: before.off,
        within: !check.off,
        seconds: Math.round((Date.now() - started) / 1000),
      })
    } catch (error) {
      rows.push({ ...item, error: (error as { code?: string }).code ?? String(error) })
    }
    // The ledger allows 10 requests a minute per account.
    await new Promise((resolve) => setTimeout(resolve, 7_000))
  }
  const within = rows.filter((row) => row.within).length
  const firstTry = rows.filter((row) => row.within && !row.corrected).length
  return {
    cases: rows.length,
    valid: rows.filter((row) => row.valid).length,
    withinOne: within,
    withinOneFirstTry: firstTry,
    costUsd: Math.round(cost * 1000) / 1000,
    rows,
  }
}
