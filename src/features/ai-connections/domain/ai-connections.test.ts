import { describe, expect, it } from 'vitest'
import { es } from '@/shared/i18n/es'
import {
  defaultToolsets,
  groupChosen,
  scopedToolsets,
  toolsetGroups,
  withGroup,
  type McpCampaign,
} from './connection'
import { pendingSchema, waitingFirst, type Pending } from './pending'
import { previewLines, reasonText, type PreviewT } from './preview-text'
import { byTool } from './usage'

/** A translator over the Spanish catalog with i18next's interpolation, count and default value. */
const t: PreviewT = (key, options = {}) => {
  const catalog = es as Record<string, string>
  const count = typeof options.count === 'number' ? options.count : undefined
  const template =
    (count !== undefined && catalog[`${key}_${count === 1 ? 'one' : 'other'}`]) ||
    catalog[key] ||
    (typeof options.defaultValue === 'string' ? options.defaultValue : key)
  return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options[name] ?? ''))
}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const campaign = (n: number, role: 'dm' | 'player', enabled = true): McpCampaign => ({
  id: id(n),
  name: `C${n}`,
  role,
  enabled,
})

describe('the database preview in the member language', () => {
  it('turns picture fields into pictures, and anything else in them into no picture (RYT-242)', () => {
    const c = id(1)
    const item = id(2)
    const path = `public/${c}/${item}/${id(3)}.webp`
    const lines = previewLines(
      t,
      {
        visible_to_players: true,
        fields: [
          { label: 'Item', value: 'Frost Dagger' },
          { label: 'Current picture', value: '' },
          { label: 'New picture', value: `item-images/${path}` },
          { label: 'New picture', value: 'item-images/../../etc/passwd' },
          { label: 'New picture', value: `character-portraits/${path}` },
        ],
      },
      'es',
    )
    expect(lines).toEqual([
      { label: 'Objeto', value: 'Frost Dagger', content: false },
      { label: 'Imagen actual', value: 'Sin imagen', content: false, picture: null },
      {
        label: 'Imagen nueva',
        value: '',
        content: false,
        picture: { bucket: 'item-images', path },
      },
      { label: 'Imagen nueva', value: 'Sin imagen', content: false, picture: null },
      { label: 'Imagen nueva', value: 'Sin imagen', content: false, picture: null },
    ])
  })

  it('translates Rytta labels and values, keeps campaign content, hides unchanged lines', () => {
    const lines = previewLines(
      t,
      {
        visible_to_players: true,
        fields: [
          { label: 'Reason', value: 'Bounty' },
          { label: 'Arin', value: '0.00 + 30 gp' },
          { label: 'Party level', value: 'none → 4' },
          { label: 'Heroic inspiration', value: 'false → false' },
          { label: 'Condition', value: 'prone on' },
          { label: 'Creature', value: 'Goblin × 3, hidden from Players' },
          { label: 'Delete the encounter', value: 'Bridge (ended, 4 combatants)' },
          { label: 'Fact', value: 'dead: Killed by the duke (suspected)' },
          { label: 'Undo', value: 'This cannot be undone' },
          { label: 'Decision', value: 'accept' },
          { label: 'State', value: 'active' },
        ],
      },
      'es',
    )
    expect(lines).toEqual([
      { label: 'Motivo', value: 'Bounty', content: false },
      { label: 'Arin', value: '0,00 → 30,00 po (+30)', content: true },
      { label: 'Nivel del grupo', value: 'ninguno → 4', content: false },
      { label: 'Condición', value: `${es['srd.condition.prone']}: sí`, content: false },
      { label: 'Criatura', value: 'Goblin × 3 · oculto a los jugadores', content: false },
      {
        label: 'Borrar el encuentro',
        value: 'Bridge · terminado · 4 combatientes',
        content: false,
      },
      {
        label: 'Hecho',
        value: 'muerto · Killed by the duke · (sospecha)',
        content: false,
      },
      { label: 'Deshacer', value: 'No se puede deshacer', content: false },
      { label: 'Decisión', value: 'aceptar', content: false },
      { label: 'Estado', value: 'activa', content: false },
    ])
  })

  it('translates the reasons Rytta keeps for a refused change, and leaves others as they are', () => {
    expect(reasonText(t, 'Insufficient gold')).toBe('No hay oro suficiente')
    expect(reasonText(t, 'Something new')).toBe('Something new')
  })
})

describe('pending changes', () => {
  const base = {
    campaign_id: id(1),
    campaign_name: 'Astyr',
    client_name: 'Claude',
    kind: 'give_gold',
    summary: { title: 'Give 30 gp' },
    preview: null,
    error: null,
    decided_at: null,
  }
  const make = (n: number, status: Pending['status'], created: string, decided?: string) =>
    pendingSchema.parse({
      ...base,
      id: id(n),
      status,
      created_at: created,
      expires_at: '2026-12-18T10:00:00Z',
      decided_at: decided ?? null,
    })

  it('lists the waiting ones as they were asked, then the decided ones, newest first', () => {
    const { waiting, decided } = waitingFirst([
      make(1, 'pending', '2026-12-17T10:05:00Z'),
      make(2, 'approved', '2026-12-17T09:00:00Z', '2026-12-17T09:10:00Z'),
      make(3, 'pending', '2026-12-17T10:01:00Z'),
      make(4, 'rejected', '2026-12-17T09:00:00Z', '2026-12-17T09:30:00Z'),
    ])
    expect(waiting.map((p) => p.id)).toEqual([id(3), id(1)])
    expect(decided.map((p) => p.id)).toEqual([id(4), id(2)])
  })

  it('reads a malformed preview or summary as missing, never as content', () => {
    const parsed = pendingSchema.parse({
      ...base,
      id: id(5),
      status: 'pending',
      created_at: '2026-12-17T10:00:00Z',
      expires_at: '2026-12-18T10:00:00Z',
      preview: { fields: 'nope' },
      summary: 'not an object',
    })
    expect(parsed.preview).toBeNull()
    expect(parsed.summary).toBeNull()
  })
})

describe('toolsets at consent (P2 A)', () => {
  it('marks what prepares content and leaves what moves the game off', () => {
    const list = [campaign(1, 'dm'), campaign(2, 'player')]
    expect(defaultToolsets(list, [id(1), id(2)])).toEqual([
      'player',
      'bestiary',
      'encounters',
      'items',
      'homebrew',
      'story',
    ])
  })

  it('switches a group as a whole and saves only what the chosen roles can use', () => {
    const economy = toolsetGroups.find((group) => group.key === 'economy')!
    const chosen = withGroup(['bestiary', 'encounters'], economy, true)
    expect(groupChosen(economy, chosen)).toBe(true)
    expect(withGroup(chosen, economy, false)).toEqual(['bestiary', 'encounters'])
    const list = [campaign(1, 'dm'), campaign(2, 'player'), campaign(3, 'dm', false)]
    expect(scopedToolsets(list, [id(2)], chosen)).toEqual(['player'])
    expect(scopedToolsets(list, [id(1)], [...chosen, 'player'])).toEqual([
      'bestiary',
      'encounters',
      'economy',
    ])
    expect(scopedToolsets(list, [id(3)], chosen)).toEqual([])
  })
})

describe('usage for super admins', () => {
  it('adds calls per tool across campaigns, most used first', () => {
    const row = (tool: string, campaignId: string, calls: number) => ({
      tool,
      toolset: 'player',
      campaign_id: campaignId,
      campaign_name: 'C',
      calls,
      ok: calls,
      pending: 0,
      refused: 0,
      rate_limited: 0,
      errors: 0,
      last_at: '2026-12-17T10:00:00Z',
    })
    expect(
      byTool([
        row('my_character', id(1), 3),
        row('quests', id(1), 5),
        row('my_character', id(2), 4),
      ]),
    ).toEqual([
      { tool: 'my_character', calls: 7, campaigns: 2 },
      { tool: 'quests', calls: 5, campaigns: 1 },
    ])
  })
})

describe('the return to the AI app', () => {
  it('follows https or the member’s own device only', async () => {
    const { safeRedirect } = await import('../data/repository')
    expect(safeRedirect('https://claude.ai/api/mcp/auth_callback?code=x')).toBe(
      'https://claude.ai/api/mcp/auth_callback?code=x',
    )
    expect(safeRedirect('http://127.0.0.1:43111/callback?code=x')).toBe(
      'http://127.0.0.1:43111/callback?code=x',
    )
    for (const bad of ['http://evil.example/cb', 'javascript:alert(1)', undefined, '/relative'])
      expect(() => safeRedirect(bad)).toThrow()
  })
})
