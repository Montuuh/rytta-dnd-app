// RYT-191 importer eval (ADR 062). Run it in the local app signed in as a super admin, against
// ai-pre (PRE spend, never production):
//   const m = await import('/scripts/ai-eval/importer.ts'); await m.runImporterEval(40, 'text')
// It renders SRD 5.2.1 entries (CC-BY-4.0) from the test fixtures as plain text, as an HTML page
// pasted as text, or as a photo of a printed page, imports each one into the Library shape and
// compares the fields the app relies on with the published entry.
// Requests are paced under the ledger's 10 a minute; a full run costs well under 2 USD.
import glossaryIndex from '../../tests/fixtures/srd/glossary/index.json'
import glossaryEn from '../../tests/fixtures/srd/glossary/en.json'
import bestiaryIndex from '../../tests/fixtures/srd/bestiary/index.json'
import bestiaryEn from '../../tests/fixtures/srd/bestiary/en.json'
import basicItems from '../../tests/fixtures/srd/items/basic-items.json'
import { statBlockToText, type StatBlock } from '../../src/features/bestiary'
import { checkProposal } from '../../src/features/ai-import/domain/entries'
import { callImporter } from '../../src/features/ai-import/data/repository'

type Row = Record<string, unknown>
type Case = { id: string; kind: string; text: string; expect: Row }

const blocksText = (blocks: Row[]) =>
  blocks
    .map((block) =>
      block.t === 'p'
        ? `${block.lead ? `${block.lead} ` : ''}${block.x}`
        : block.t === 'ul'
          ? (block.items as string[]).map((item) => `- ${item}`).join('\n')
          : (block.rows as string[][]).map((row) => row.join(' | ')).join('\n'),
    )
    .join('\n')

/** 20 spells, 12 creatures and 8 items spread across the fixtures. */
export function cases(): Case[] {
  const spells = (glossaryIndex as Row[]).filter((row) => row.cat === 'spell')
  const pick = <T>(list: T[], count: number) =>
    Array.from({ length: count }, (_, i) => list[Math.floor((i * list.length) / count)]!)
  const out: Case[] = []
  for (const row of pick(spells, 20)) {
    const body = (glossaryEn as Record<string, Row>)[row.id as string]!
    const spell = body.spell as Row
    const level = row.lv === 0 ? `${row.sc} cantrip` : `Level ${row.lv} ${row.sc}`
    out.push({
      id: row.id as string,
      kind: 'spell',
      text: [
        row.en,
        level,
        `Casting Time: ${spell.time}`,
        `Range: ${spell.range}`,
        `Components: ${(spell.components as string).split('').join(', ')}${spell.material ? ` (${spell.material})` : ''}`,
        `Duration: ${spell.duration}`,
        blocksText(body.blocks as Row[]),
      ].join('\n'),
      expect: { name: row.en, lv: row.lv, sc: row.sc, components: spell.components },
    })
  }
  const monsters = (bestiaryIndex as { monsters: Row[] }).monsters
  for (const row of pick(monsters, 12)) {
    const block = (bestiaryEn as { monsters: Record<string, StatBlock> }).monsters[
      row.id as string
    ]!
    out.push({
      id: row.id as string,
      kind: 'creature',
      text: statBlockToText(block, 'en'),
      expect: { name: row.en, cr: row.cr, ac: row.ac, hp: row.hp, type: row.type },
    })
  }
  for (const item of pick((basicItems as { items: Row[] }).items, 8)) {
    const name = (item.name as { en: string }).en
    const props = item.properties as Row
    out.push({
      id: item.key as string,
      kind: 'item',
      text: [
        name,
        `${item.category}`,
        `Cost: ${(item.costCp as number) / 100} gp; Weight: ${item.weightLb} lb.`,
        props.dice ? `Damage: ${props.dice} ${props.damageType ?? ''}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      expect: { name, category: item.category, costCp: item.costCp, weightLb: item.weightLb },
    })
  }
  return out
}

const same = (a: unknown, b: unknown) =>
  typeof a === 'string' && typeof b === 'string'
    ? a.trim().toLowerCase() === b.trim().toLowerCase()
    : a === b

function fields(kind: string, entry: Row): Row {
  const data = entry.data as Row
  const index = (data.index ?? {}) as Row
  const en = (data.en ?? {}) as Row
  if (kind === 'spell')
    return {
      name: entry.name_en,
      lv: index.lv,
      sc: index.sc,
      components: (en.spell as Row | undefined)?.components,
    }
  if (kind === 'creature')
    return { name: entry.name_en, cr: index.cr, ac: index.ac, hp: index.hp, type: index.type }
  return {
    name: entry.name_en,
    category: index.category,
    costCp: index.costCp,
    weightLb: index.weightLb,
  }
}

export type Variant = 'text' | 'html' | 'photo'

const escapeHtml = (text: string) =>
  text.replace(/[&<>]/g, (char) => (char === '&' ? '&amp;' : char === '<' ? '&lt;' : '&gt;'))

/** The case as a web page's markup: a heading, then one paragraph per line. */
function asHtml(text: string): string {
  const [title, ...rest] = text.split('\n')
  const body = rest.map((line) => `<p>${escapeHtml(line)}</p>`).join('')
  return `<html><body><article><h1>${escapeHtml(title ?? '')}</h1>${body}</article></body></html>`
}

/** The case printed on a page and photographed: dark serif text on paper, wrapped to the width. */
function asPhoto(text: string): string {
  const width = 1000
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')!
  context.font = '24px Georgia'
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    let line = ''
    for (const word of paragraph.split(' ')) {
      const next = line ? `${line} ${word}` : word
      if (context.measureText(next).width > width - 60 && line) {
        lines.push(line)
        line = word
      } else line = next
    }
    lines.push(line)
  }
  canvas.width = width
  canvas.height = Math.min(4000, 60 + lines.length * 32)
  context.fillStyle = '#f4ecd8'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = '#222'
  context.font = '24px Georgia'
  lines.forEach((line, i) => context.fillText(line, 30, 44 + i * 32))
  return canvas.toDataURL('image/jpeg', 0.85).split(',')[1]!
}

function source(item: Case, variant: Variant) {
  if (variant === 'html') return { text: asHtml(item.text) }
  if (variant === 'photo')
    return { file: { name: `${item.id}.jpg`, mediaType: 'image/jpeg', data: asPhoto(item.text) } }
  return { text: item.text }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export async function runImporterEval(limit = 40, variant: Variant = 'text') {
  const report = []
  let valid = 0
  let exact = 0
  let total = 0
  let cost = 0
  for (const item of cases().slice(0, limit)) {
    const started = Date.now()
    let row: Row = { id: item.id, kind: item.kind }
    try {
      const done = await callImporter({
        requestId: crypto.randomUUID(),
        campaignId: null,
        input: {
          mode: 'read',
          target: 'library',
          language: 'en',
          hint: item.kind,
          ...source(item, variant),
        },
        signal: new AbortController().signal,
        onEntry: () => {},
      })
      cost += done.costUsd
      const proposal = checkProposal(done.entries[0], 'library', 'en')
      if (proposal.ok) valid++
      const got = proposal.ok ? fields(item.kind, proposal.entry as unknown as Row) : {}
      const misses = Object.keys(item.expect).filter((key) => !same(got[key], item.expect[key]))
      total += Object.keys(item.expect).length
      exact += Object.keys(item.expect).length - misses.length
      row = { ...row, valid: proposal.ok, misses, detail: proposal.ok ? '' : proposal.detail }
    } catch (error) {
      row = { ...row, valid: false, error: (error as Error).message }
      total += Object.keys(item.expect).length
    }
    report.push(row)
    // The ledger allows 10 requests a minute per account.
    await wait(Math.max(0, 6500 - (Date.now() - started)))
  }
  return {
    variant,
    entries: report.length,
    valid,
    fieldsExact: total ? Math.round((exact / total) * 1000) / 10 : 0,
    costUsd: Math.round(cost * 10000) / 10000,
    failures: report.filter((row) => !row.valid || (row.misses as string[] | undefined)?.length),
  }
}
