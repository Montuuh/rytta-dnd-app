import { createInstance } from 'i18next'
import { beforeAll, describe, expect, it } from 'vitest'
import { newsEn } from '@/shared/i18n/news-en'
import { newsEs } from '@/shared/i18n/news-es'
import { groupNews } from './group'
import { newsKinds } from './news'
import {
  awayWhen,
  bellCount,
  bellLabel,
  groupHeading,
  hubCount,
  newsLines,
  newsWhen,
  noticeLines,
  rowTime,
  signedGold,
  trayEnd,
  type NewsText,
} from './text'
import { id, row } from './test-rows'

const i18n = createInstance()
beforeAll(async () => {
  await i18n.init({
    resources: { es: { translation: newsEs }, en: { translation: newsEn } },
    lng: 'es',
    fallbackLng: false,
    keySeparator: false,
    interpolation: { escapeValue: false },
  })
})
const say = (text: NewsText | null): string | null => {
  if (!text) return null
  const params: Record<string, string | number> = {}
  for (const [name, value] of Object.entries(text.params))
    params[name] = typeof value === 'object' ? (say(value) ?? '') : value
  return i18n.t(text.key, params)
}
const es = { language: 'es', someone: 'Alguien' }
const lines = (...args: Parameters<typeof row>) => {
  const result = newsLines(row(...args), es)
  return { title: say(result.title), detail: say(result.detail), undone: result.undone }
}

describe('news copy', () => {
  it('has the same keys in Spanish and English, with no em dash', () => {
    expect(Object.keys(newsEs).sort()).toEqual(Object.keys(newsEn).sort())
    for (const value of [...Object.values(newsEs), ...Object.values(newsEn)])
      expect(value).not.toContain('\u2014')
  })

  it('writes every kind with keys that exist in both catalogues', () => {
    for (const language of ['es', 'en']) {
      const fixed = i18n.cloneInstance({ lng: language })
      for (const kind of newsKinds) {
        const result = newsLines(row(kind), { language, someone: 'X' })
        for (const text of [result.title, result.detail]) {
          if (!text) continue
          const said = fixed.t(text.key, text.params)
          expect(said, `${kind} ${text.key}`).not.toBe(text.key)
          expect(said).not.toMatch(/\{\{/)
        }
      }
    }
  })

  it('reads gold as "+50 po · reason" with who and the new balance', () => {
    expect(lines('gold_changed')).toEqual({
      title: '+50 po · Recompensa del alcalde',
      detail: 'De Koka · ahora tienes 182 po',
      undone: false,
    })
    expect(
      lines('gold_changed', {
        actor_name: null,
        payload: { delta: -20, movement: 'charge', reason: ' ', balance_after: 162 },
      }),
    ).toMatchObject({ title: '−20 po', detail: 'Ahora tienes 162 po' })
    expect(signedGold(1250.5, 'es')).toBe('+1250,50')
  })

  it('names loot, its extra items and the gold that came with it', () => {
    expect(lines('item_received')).toMatchObject({
      title: 'Koka te ha dado Espada larga +1',
      detail: 'En Inventario',
    })
    const loot = lines('item_received', {
      payload: {
        items: [
          { event_id: id(1), name: 'Poción de curación', quantity: 3 },
          { event_id: id(2), name: 'Cuerda', quantity: 1 },
        ],
        more: 1,
        gold: { delta: 50, reason: 'Botín del ogro', group_id: id(3) },
      },
    })
    expect(loot).toMatchObject({
      title: 'Koka te ha dado Poción de curación ×3 y 2 cosas más',
      detail: '+50 po · Botín del ogro',
    })
    expect(lines('item_removed').title).toBe('Koka te ha quitado Antorcha ×2')
  })

  it('keeps an undone row with its text, flagged to be struck through', () => {
    expect(lines('gold_changed', { undone: true })).toMatchObject({
      title: '+50 po · Recompensa del alcalde',
      undone: true,
    })
  })

  it('shows decisions with the DM note', () => {
    expect(
      lines('proposal_decided', {
        payload: {
          status: 'accepted',
          proposal_kind: 'new',
          item_name: 'Amuleto',
          dm_note: 'Bien visto',
        },
      }),
    ).toMatchObject({
      title: 'Tu propuesta «Amuleto»',
      detail: 'Aceptada · «Bien visto»',
    })
    expect(
      lines('order_decided', {
        payload: {
          status: 'countered',
          order_kind: 'sale',
          shop_name: 'La Forja',
          total: 12,
          dm_note: null,
        },
      }),
    ).toMatchObject({ title: 'Tu venta en La Forja', detail: 'Contraoferta: 12 po' })
  })

  it('uses the mockup copy for party-wide kinds', () => {
    expect(lines('quest_revealed')).toMatchObject({
      title: 'Nueva misión: El pozo seco',
      detail: 'En Misiones',
    })
    expect(lines('quest_changed', { subject: null }).title).toBe('Ha cambiado una misión')
    expect(lines('shop_opened', { subject: { title: 'La Forja' } }).title).toBe('Se abre La Forja')
    expect(lines('chronicle_revealed').detail).toBe('Revelado en Crónicas')
    expect(lines('level_available')).toMatchObject({
      title: 'El grupo sube a nivel 4',
      detail: 'Puedes subir de nivel',
    })
    expect(lines('rest_resolved').title).toBe('Descanso largo concedido')
    expect(
      lines('trade_invited', {
        actor_name: null,
        subject: null,
        payload: { trade_id: id(1) },
      }).title,
    ).toBe('Alguien te ofrece un intercambio')
    expect(lines('trade_invited').title).toBe('Iván te ofrece un intercambio')
    expect(lines('trade_ended')).toMatchObject({
      title: 'Intercambio con Iván hecho',
      detail: 'Recibes Daga',
    })
  })

  it('heads groups with "Hoy", "Ayer", the date or the session', () => {
    const now = Date.parse('2026-12-15T12:00:00Z')
    const [today, session, yesterday, older] = groupNews(
      [
        row('gold_changed', { updated_at: '2026-12-15T09:00:00Z' }),
        row('gold_changed', {
          updated_at: '2026-12-14T23:00:00Z',
          session: { id: id(1), episode: null, opened_at: '2026-12-14T18:00:00Z' },
        }),
        row('gold_changed', { updated_at: '2026-12-14T09:00:00Z' }),
        row('gold_changed', { updated_at: '2026-12-10T09:00:00Z' }),
      ],
      'UTC',
    )
    expect(say(groupHeading(today!, now, 'es', 'UTC'))).toBe('Hoy')
    expect(say(groupHeading(session!, now, 'es', 'UTC'))).toBe('Sesión del 14 dic')
    expect(say(groupHeading(yesterday!, now, 'es', 'UTC'))).toBe('Ayer')
    expect(say(groupHeading(older!, now, 'es', 'UTC'))).toBe('10 dic')
  })

  it('says when loot arrived', () => {
    const now = Date.parse('2026-12-15T22:00:00Z')
    expect(say(newsWhen('2026-12-15T20:42:00Z', now, 'es', 'UTC'))).toBe('hoy, 20:42')
    expect(say(newsWhen('2026-12-14T09:05:00Z', now, 'es', 'UTC'))).toBe('ayer, 9:05')
  })

  it('labels the bell, caps its count and counts the hub', () => {
    expect(say(bellLabel(3))).toBe('Novedades, 3 sin ver')
    expect(say(bellLabel(0))).toBe('Novedades')
    expect([bellCount(0), bellCount(4), bellCount(12)]).toEqual(['', '4', '9+'])
    expect(say(hubCount(3))).toBe('3 novedades')
    expect(say(hubCount(1))).toBe('1 novedad')
    expect(hubCount(0)).toBeNull()
  })

  it('times rows, ends the tray and words a folded notice', () => {
    const now = Date.parse('2026-12-15T22:00:00Z')
    expect(rowTime('2026-12-15T20:42:00Z', now, 'es', 'UTC')).toBe('20:42')
    expect(rowTime('2026-12-14T20:42:00Z', now, 'es', 'UTC')).toBe('14 dic')
    expect(say(trayEnd(now, 'es', 'UTC'))).toBe(
      'Desde el 15 nov. Lo anterior sigue en Inventario, Misiones y Crónicas.',
    )
    const loot = row('item_received')
    const one = noticeLines({ kind: 'one', row: loot }, es)
    expect([say(one.title), say(one.message)]).toEqual([
      'Koka te ha dado Espada larga +1',
      'En Inventario',
    ])
    const many = noticeLines(
      { kind: 'many', count: 3, rows: [row('gold_changed'), loot, row('quest_revealed')] },
      es,
    )
    expect([say(many.title), say(many.message)]).toEqual([
      '3 novedades',
      'Espada larga +1 y 2 novedades más',
    ])
    const two = noticeLines(
      { kind: 'many', count: 2, rows: [row('gold_changed'), row('quest_revealed')] },
      es,
    )
    expect(say(two.message)).toBe('+50 po y 1 novedad más')
  })

  it('tells a delivery the DM undid in part as it now stands', () => {
    const part = newsLines(
      row('item_received', {
        payload: {
          items: [
            { event_id: id(1), name: 'Espada larga +1', quantity: 1, undone: true },
            { event_id: id(2), name: 'Cuerda', quantity: 1 },
          ],
          more: 3,
          more_undone: 1,
          gold: { delta: 50, reason: 'Botín', group_id: id(3), undone: true },
        },
      }),
      es,
    )
    expect([say(part.title), say(part.detail), say(part.note)]).toEqual([
      'Koka te ha dado Cuerda y 2 cosas más',
      'En Inventario',
      '3 cosas deshechas',
    ])
    expect(part.undone).toBe(false)
    expect(newsLines(row('item_received', { undone: true }), es).note).toBeNull()
  })

  it('writes English times without a leading zero', () => {
    const now = Date.parse('2026-12-15T22:00:00Z')
    expect(rowTime('2026-12-15T18:34:00Z', now, 'en', 'UTC')).toBe('6:34 PM')
    expect(rowTime('2026-12-15T18:34:00Z', now, 'es', 'UTC')).toBe('18:34')
  })

  it('says what the DM left in the stash, in the language of the reader', () => {
    expect(lines('stash_left')).toMatchObject({
      title: 'Koka ha dejado en el alijo Farol y 1 cosa más',
      detail: '+120 po',
    })
    const lantern = {
      definition_id: id(722),
      name: 'Farol',
      translations: { en: { name: 'Lantern' } },
      icon: 'lantern',
      category: 'gear',
    }
    const one = row('stash_left', {
      actor_name: null,
      subject: { title: 'Farol', things: [lantern] },
      payload: { items: [{ event_id: id(1), name: 'Farol', quantity: 2 }] },
    })
    expect(say(newsLines(one, es).title)).toBe('El DM ha dejado en el alijo Farol ×2')
    expect(newsLines(one, { ...es, language: 'en' }).title.params.item).toBe('Lantern ×2')
    expect(lines('stash_left', { payload: { gold: { delta: 40, reason: 'Del faro' } } })).toEqual({
      title: 'Koka ha dejado en el alijo 40 po',
      detail: 'Del faro',
      undone: false,
    })
  })

  it('tells a share of the stash’s gold as such', () => {
    const payload = { delta: 48, movement: 'stash_share', balance_after: 73 }
    expect(lines('gold_changed', { actor_name: 'Tomás', payload })).toMatchObject({
      title: '+48 po · del alijo',
      detail: 'Repartido por Tomás · ahora tienes 73 po',
    })
  })

  it('says the day something was given to a character who was away', () => {
    const now = Date.parse('2026-12-30T20:00:00Z')
    const when = (at: string) => say(awayWhen(at, now, 'es', 'UTC'))
    expect(when('2026-12-23T21:00:00Z')).toBe('el 23 dic, cuando no estabas')
    expect(when('2026-12-29T21:00:00Z')).toBe('ayer, cuando no estabas')
    expect(when('2026-12-30T10:00:00Z')).toBe('hoy, cuando no estabas')
  })
})
