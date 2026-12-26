import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Campaign } from '@/features/campaigns'
import type { HomebrewEntry } from '../domain/homebrew'
import type { RulePack } from '../domain/packs'

const user = '10000000-0000-4000-8000-000000000001'
const campaignId = '20000000-0000-4000-8000-000000000001'
const seen = vi.hoisted(() => ({ campaign: null as unknown }))

vi.mock('@/shared/lib/config', () => ({ config: { VITE_DATA_MODE: 'supabase' } }))
vi.mock('@/features/auth', () => ({ useAuth: () => ({ state: { user: { id: user } } }) }))
vi.mock('@/features/campaigns', () => ({ useCampaign: () => seen.campaign }))
vi.mock('./reference-sheet', () => ({ ReferenceSheet: () => null }))
vi.mock('./homebrew-manager', () => ({
  useHomebrewManager: () => ({ manage: null, busy: false, element: null }),
}))

const { homebrewQuery, ruleIndexQuery, rulePacksQuery } = await import('../api')
const { CampaignGlossaryLayer } = await import('./glossary-layer')
const { useGlossary } = await import('./glossary-context')
type Glossary = NonNullable<ReturnType<typeof useGlossary>>

const pack: RulePack = {
  id: '30000000-0000-4000-8000-000000000001',
  ref: 'aaaaaaaa',
  title_en: 'SRD',
  title_es: 'SRD',
  srd: true,
  category: 'rules',
  version: 1,
  enabled: true,
  hidden: [],
}
const houseRule: HomebrewEntry = {
  id: '40000000-0000-4000-8000-000000000001',
  campaign_id: campaignId,
  category: 'rule',
  name: 'Marea traicionera',
  aliases: [],
  summary: 'El agua sube cada seis horas.',
  body: '',
  facts: [],
  srd_ref: 'rule.cover',
  revision: 1,
  created_by: null,
  updated_by: null,
  updated_at: '2026-12-01T00:00:00Z',
}

/** The glossary a screen reads with the house rules already in this session's cache. */
function read(role: Campaign['role'], modules: string[], homebrewFails = false): Glossary {
  seen.campaign = { id: campaignId, role, player_modules: modules }
  const cache = new QueryClient()
  cache.setQueryData(rulePacksQuery(user, campaignId).queryKey, [pack])
  cache.setQueryData(ruleIndexQuery(user, campaignId, pack).queryKey, {
    version: 1,
    rows: [{ id: 'rule.cover', cat: 'rule', en: 'Cover', es: 'Cobertura' }],
    classRows: [],
    unreadable: 0,
  })
  const key = homebrewQuery(user, campaignId).queryKey
  cache.setQueryData(key, [houseRule])
  if (homebrewFails)
    cache
      .getQueryCache()
      .find({ queryKey: key })!
      .setState({
        status: 'error',
        error: new Error('forbidden'),
      })
  const report = vi.fn<(glossary: Glossary | null) => void>()
  const Probe = () => {
    report(useGlossary())
    return null
  }
  const wrapped = createElement(
    MantineProvider,
    null,
    createElement(
      QueryClientProvider,
      { client: cache },
      createElement(MemoryRouter, null, createElement(Routed, { probe: Probe })),
    ),
  )
  renderToStaticMarkup(wrapped)
  return report.mock.lastCall![0]!
}
const { Route, Routes } = await import('react-router')
const Routed = ({ probe }: { probe: () => null }) =>
  createElement(
    Routes,
    null,
    createElement(
      Route,
      { element: createElement(CampaignGlossaryLayer) },
      createElement(Route, { path: '*', element: createElement(probe) }),
    ),
  )

describe('house rules follow the Glossary module, cache included (RYT-257)', () => {
  beforeEach(() => vi.stubGlobal('localStorage', undefined))
  const names = (glossary: Glossary) => glossary.catalog!.entries.map((entry) => entry.name)

  it('lists them while the module is on, and always for the DM', () => {
    expect(names(read('player', ['party', 'glossary']))).toContain('Marea traicionera')
    expect(names(read('dm', []))).toContain('Marea traicionera')
  })

  it('drops them at once when the module is off, whatever the cache still holds', () => {
    // The DM in Player view reads the campaign as a Player, so this is both readers.
    const glossary = read('player', ['party'])
    expect(names(glossary)).toEqual(['Cobertura'])
    expect(glossary.catalog!.byId.has(`homebrew.${houseRule.id}`)).toBe(false)
    expect(glossary.catalog!.houseRules.size).toBe(0)
    expect(glossary.linker!.lookup('Marea traicionera')).toBeFalsy()
  })

  it('says nothing about a refused read of rules the reader no longer has', () => {
    const glossary = read('player', ['party'], true)
    expect(glossary.loadError).toBeNull()
    expect(glossary.homebrewError).toBeNull()
  })
})
