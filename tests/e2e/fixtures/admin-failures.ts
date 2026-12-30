// RYT-276 SDK contract fixture: what failed on people's devices, as a super admin reads it. Who may
// read it is verified against PostgreSQL in tests/database/failure-reports.test.ts.
type Json = Record<string, unknown>
type Failure = Json & {
  id: string
  kind: string
  resolved_at: string | null
  people: { name: string | null; account: boolean; times: number }[]
  notes: { note: string; name: string | null; account: boolean; at: string }[]
}
export type FailuresFixture = 'some' | 'many' | 'none'

export const brokenId = '70000000-0000-4000-8000-000000000001'
export const toldId = '70000000-0000-4000-8000-000000000003'
const build = `cf9ed399e324-${Date.UTC(2026, 11, 26, 11, 30).toString(36)}`
const phone = { device: 'iPhone', browser: 'Safari', installed: true }

const some = (): Failure[] => [
  {
    id: brokenId,
    kind: 'crash',
    place: '/campaign/:id/inventory',
    operation: null,
    code: null,
    times: 3,
    first_at: '2026-12-27T20:14:00Z',
    last_at: '2026-12-27T20:40:00Z',
    resolved_at: null,
    build,
    error: 'TypeError: cannot read slot, there is no value',
    trace:
      'Xe (inventory-Bx12ab_9.js:12:3456)\nrenderWithHooks (react-dom-a1b2c3d4.js:1:22817)\n--\nSheet (inventory-Bx12ab_9.js:12:3390)',
    people: [
      { name: 'ilse', account: true, times: 2 },
      { name: 'tomas', account: true, times: 1 },
    ],
    campaigns: ['The Sunken Coast'],
    devices: [phone],
    notes: [
      {
        note: 'Había tocado el arco para equiparlo',
        name: 'ilse',
        account: true,
        at: '2026-12-27T20:15:00Z',
      },
    ],
  },
  {
    id: '70000000-0000-4000-8000-000000000002',
    kind: 'server',
    place: '/campaign/:id/shops',
    operation: 'rpc/purchase_shop_items',
    code: '57014',
    times: 12,
    first_at: '2026-12-27T21:05:00Z',
    last_at: '2026-12-27T21:09:00Z',
    resolved_at: null,
    build,
    error: '57014',
    trace: null,
    people: [
      { name: 'bruna', account: true, times: 6 },
      { name: 'ilse', account: true, times: 3 },
      { name: 'sael', account: true, times: 2 },
      { name: null, account: true, times: 1 },
    ],
    campaigns: ['Ironwood Vale', 'The Sunken Coast'],
    devices: [{ device: 'Android', browser: 'Chrome', installed: false }, phone],
    notes: [],
  },
  {
    id: toldId,
    kind: 'told',
    place: '/campaign/:id/party/:id',
    operation: null,
    code: null,
    times: 1,
    first_at: '2026-12-27T21:31:00Z',
    last_at: '2026-12-27T21:31:00Z',
    resolved_at: null,
    build,
    error: null,
    trace: null,
    people: [{ name: 'tomas', account: true, times: 1 }],
    campaigns: ['The Sunken Coast'],
    devices: [phone],
    notes: [
      {
        note: 'El veneno no se quita al descansar',
        name: 'tomas',
        account: true,
        at: '2026-12-27T21:31:00Z',
      },
    ],
  },
  {
    id: '70000000-0000-4000-8000-000000000004',
    kind: 'file',
    place: '/',
    operation: null,
    code: null,
    times: 1,
    first_at: '2026-12-21T09:00:00Z',
    last_at: '2026-12-21T09:00:00Z',
    resolved_at: '2026-12-22T10:00:00Z',
    build,
    error: 'Missing file: chronicles.js',
    trace: null,
    people: [{ name: null, account: false, times: 1 }],
    campaigns: [],
    devices: [phone],
    notes: [],
  },
]

export function failuresState(options: FailuresFixture = 'none') {
  const failures = options === 'none' ? [] : some()
  // A list so long that the page of a failure is far below it.
  if (options === 'many')
    for (let n = 1; n < 100; n += 1)
      failures.push({
        ...failures[1]!,
        id: `70000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`,
      })
  const open = () => failures.filter(({ resolved_at }) => !resolved_at)
  return {
    answer(method: string, body: Json): { data: unknown; status?: number } | null {
      const failure = failures.find(({ id }) => id === body.target)
      switch (method) {
        case 'admin_count_failures':
          return { data: open().length }
        case 'admin_list_failures':
          return {
            data: failures
              .map(
                ({
                  people,
                  notes,
                  id,
                  kind,
                  place,
                  operation,
                  code,
                  last_at,
                  resolved_at,
                  times,
                }) => {
                  const accounts = people.filter(({ account }) => account)
                  return {
                    ...{ id, kind, place, operation, code, last_at, resolved_at, times },
                    people: accounts.length,
                    names: accounts.flatMap(({ name }) => name ?? []).slice(0, 3),
                    note: kind === 'told' ? notes[0]!.note : null,
                  }
                },
              )
              .sort((a, b) => Number(!!a.resolved_at) - Number(!!b.resolved_at)),
          }
        case 'admin_get_failure':
          return failure
            ? { data: failure }
            : { data: { code: 'P0002', message: 'Failure not found' }, status: 400 }
        case 'admin_resolve_failure':
          failure!.resolved_at = body.resolved ? '2026-12-28T09:00:00Z' : null
          return { data: null }
      }
      return null
    },
  }
}
