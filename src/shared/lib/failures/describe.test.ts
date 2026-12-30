import { z } from 'zod'
import { describe, expect, it } from 'vitest'
import { describeError, isFault, traceOf } from './describe'
import { browserOf, deviceOf } from './device'
import { fileName, noteIfMissing } from './missing-file'
import { campaignOf, placeOf } from './place'
import { operationOf, serverFailure } from './server'

const id = '5d537803-5a0e-4bb6-9d20-0123456789ab'
const error = (name: string, message: string) => Object.assign(new Error(message), { name })

describe('what is said of an error', () => {
  it('gives one cause to the same mistake in each engine and build', () => {
    const causes = [
      "Cannot read properties of undefined (reading 'slot')",
      "Cannot read properties of null (reading 'slot')",
      "undefined is not an object (evaluating 'e.slot')",
      "null is not an object (evaluating 'tn.item.slot')",
      'can\'t access property "slot", e is undefined',
      'can\'t access property "slot", tn.item is null',
    ].map((message) => describeError(error('TypeError', message)))
    for (const said of causes)
      expect(said).toEqual({
        cause: 'TypeError:slot',
        error: 'TypeError: cannot read slot, there is no value',
      })
    expect(describeError(error('TypeError', 'e.map is not a function'))).toEqual({
      cause: 'TypeError:map not a function',
      error: 'TypeError: e.map is not a function',
    })
    // The one letter is the build's, and changes with it.
    expect(describeError(error('ReferenceError', 'e is not defined')).cause).toBe(
      describeError(error('ReferenceError', 'tn is not defined')).cause,
    )
    expect(
      describeError(
        error(
          'NotFoundError',
          "Failed to execute 'removeChild' on 'Node': The node to be removed is not a child of this node.",
        ),
      ),
    ).toEqual({
      cause: 'NotFoundError:Node.removeChild',
      error: 'NotFoundError: removeChild failed on Node',
    })
    expect(
      describeError(
        new Error('Minified React error #185; visit https://react.dev/errors/185?args[]=Ilse for'),
      ),
    ).toEqual({ cause: 'React:185', error: 'React error #185' })
  })

  it('never carries what somebody wrote, with quotes or without', () => {
    const secret = "Ilse's secret: la bruja del faro"
    const messages = [
      // Said by the engines themselves (V8, JavaScriptCore, SpiderMonkey).
      `Unexpected token 'I', "${secret}" is not valid JSON`,
      `Unexpected token 'I', ..."x":Ilse la br"... is not valid JSON`,
      `JSON Parse error: Unexpected identifier "Ilse"`,
      `JSON.parse: bad value Ilse`,
      `Cannot use 'in' operator to search for 'attrs' in ${secret}`,
      `Invalid regular expression: /Ilse (la bruja/: Unterminated group`,
      `Invalid time zone specified: Ilse la bruja`,
      `Cannot read properties of undefined (reading 'Ilse la bruja')`,
      `Cannot read properties of undefined (reading 'Ilse')`,
      `undefined is not an object (evaluating 'e["Ilse"].slot')`,
      `can't access property "Ilse", e is undefined`,
      `e.Ilse la bruja is not a function`,
      `Failed to execute 'open' on 'Window': 'Ilse' is not a valid URL`,
      `Invalid unit argument for format() 'Ilse'`,
      // And by whoever throws.
      `Unknown name “${secret}”`,
      `unknown creature ilse la bruja`,
      `Ilse`,
      `ilse@example.com ${id} https://rytta.app/unirse/ILSE?name=Ilse`,
    ]
    for (const name of ['TypeError', 'SyntaxError', 'RangeError', 'Error', 'Ilse la bruja'])
      for (const message of messages) {
        const said = describeError(error(name, message))
        expect(`${said.error} ${said.cause}`, message).not.toMatch(/ilse|bruja|faro|secret/i)
        expect(said.error).toMatch(/^[\x20-\x7e]{1,300}$/)
        expect(said.cause.length).toBeLessThanOrEqual(160)
      }
  })

  it('names one it does not know by the file that threw it, the same in each build', () => {
    const thrown = (hash: string) =>
      describeError(
        Object.assign(new Error('Ilse'), {
          stack: `Error: Ilse\n    at Xe (https://rytta.app/assets/shops-${hash}.js:12:3456)`,
        }),
      )
    expect(thrown('Bx12ab_9')).toEqual({ error: 'Error', cause: 'Error@shops.js' })
    expect(thrown('zzzzzzzz')).toEqual(thrown('Bx12ab_9'))
  })

  it('says where data was not understood, without its values or a key that is a name', () => {
    const shape = z.object({
      items: z.array(z.object({ slot: z.enum(['head']) })),
      byName: z.record(z.string(), z.number()),
    })
    const read = shape.safeParse({ items: [{ slot: 'Ilse' }], byName: { 'Ilse la bruja': 'x' } })
    const said = describeError(read.error)
    expect(said.cause).toBe('ZodError:items.#.slot: invalid_value')
    expect(said.error).toMatch(/^ZodError: items\.#\.slot: invalid_value; \*\.\*: invalid_type/)
    expect(JSON.stringify(said)).not.toContain('Ilse')
    expect(isFault(read.error)).toBe(true)
  })

  it('stands anything that is thrown', () => {
    for (const thrown of [null, undefined, 'Ilse', 7, {}, { message: 5 }, { message: 'Ilse' }, []])
      expect(JSON.stringify(describeError(thrown)), String(thrown)).not.toContain('Ilse')
  })

  it('keeps of a stack the frames in files of the program', () => {
    const chrome = [
      'TypeError: Ilse la bruja',
      '    at Xe (https://rytta.app/assets/shops-Bx12ab_9.js:12:3456)',
      '    at async https://rytta.app/assets/index-a1b2c3d4.js?v=2:1:22',
      '    at Array.map (<anonymous>)',
      '    at new Ye (https://rytta.app/assets/index-a1b2c3d4.js:5:6)',
      '    at Object.on [as onClick] (https://rytta.app/assets/index-a1b2c3d4.js:3:4)',
      '    at x (chrome-extension://abcdef/content.js:1:2)',
      '    at y (https://rytta.app/unirse/K7PQ2M:12:3)',
      '    at z (https://rytta.app/?code=4f5e:1:2)',
    ].join('\n')
    expect(traceOf(chrome)).toBe(
      'Xe (shops-Bx12ab_9.js:12:3456)\nindex-a1b2c3d4.js:1:22\nYe (index-a1b2c3d4.js:5:6)\nObject.on (index-a1b2c3d4.js:3:4)',
    )
    expect(
      traceOf(
        'Xe@https://rytta.app/assets/shops-Bx12ab_9.js:12:3456\nx@https://rytta.app/unirse/K7PQ2M:12:3\nmap@[native code]\nasync*Ye@https://rytta.app/assets/b.js:3:4\n@https://rytta.app/assets/a.js:1:2',
      ),
    ).toBe('Xe (shops-Bx12ab_9.js:12:3456)\nYe (b.js:3:4)\na.js:1:2')
    expect(traceOf(undefined)).toBe('')
    expect(
      traceOf(`${'at x (https://rytta.app/a.js:1:2)\n'.repeat(500)}`).split('\n'),
    ).toHaveLength(12)
  })

  it('tells a fault from a refusal and from a lost connection', () => {
    for (const fault of [error('TypeError', 'x is undefined'), error('RangeError', 'Invalid time')])
      expect(isFault(fault), fault.message).toBe(true)
    for (const other of [
      new Error('unavailable'),
      error('ShopError', 'not enough gold'),
      error('AbortError', 'The operation was aborted'),
      // One for each browser.
      error('TypeError', 'Failed to fetch'),
      error('TypeError', 'Load failed'),
      error('TypeError', 'NetworkError when attempting to fetch resource.'),
      error('TypeError', 'The network connection was lost.'),
      'text',
      null,
    ])
      expect(isFault(other), String(other)).toBe(false)
  })
})

describe('which answers of the server are a failure', () => {
  const rpc = 'https://x.supabase.co/rest/v1/rpc/buy_item'
  const said = (code: string, message = 'x') => ({ code, message })

  it('not the ones the database gives on purpose, a session that ended or too many requests', () => {
    for (const [status, body] of [
      [200, null],
      [400, said('P0001', 'Not enough gold')],
      [400, said('P0002')],
      [400, said('22023')],
      [403, said('42501', 'Forbidden')],
      [409, said('40001')],
      [406, said('PGRST116')],
      [401, said('PGRST303')],
      [400, said('PGRST301')],
      [429, null],
    ] as const)
      expect(serverFailure(rpc, status, body), String(status)).toBeNull()
  })

  it('but a broken one, with its operation and no value of anybody', () => {
    expect(serverFailure(rpc, 500, said('57014', 'canceling statement due to timeout'))).toEqual({
      operation: 'rpc/buy_item',
      code: '57014',
      error: '57014',
    })
    expect(
      serverFailure(rpc, 400, said('22P02', 'invalid input syntax for type uuid: "Ilse"'))!.error,
    ).toBe('22P02')
    const schema = (code: string, message: string) =>
      serverFailure(rpc, 409, said(code, message))!.error
    expect(schema('23505', 'duplicate key violates constraint "items_pkey"')).toBe(
      '23505: duplicate key violates constraint "items_pkey"',
    )
    expect(schema('42703', 'column "gold" of relation "x" does not exist')).toBe(
      '42703: column "gold" of relation "x" does not exist',
    )
    expect(schema('42601', 'syntax error at or near "Ilse la bruja" there')).toBe(
      '42601: syntax error at or near',
    )
    expect(serverFailure(rpc, 404, said('PGRST202'))!.code).toBe('PGRST202')
    expect(serverFailure(rpc, 503, null)).toMatchObject({ code: 'HTTP503' })
    expect(serverFailure(rpc.replace('buy_item', 'report_failure'), 500, null)).toBeNull()
  })

  it('and of the other services only what they do not say on purpose', () => {
    const at = (path: string, status: number) =>
      serverFailure(`https://x.supabase.co/${path}`, status, null)?.operation ?? null
    expect(at('functions/v1/ai', 503)).toBeNull()
    expect(at('functions/v1/ai', 500)).toBe('functions/ai')
    expect(at('auth/v1/token?grant_type=password', 400)).toBeNull()
    expect(at('auth/v1/token?grant_type=password', 500)).toBe('auth/token')
    expect(at(`storage/v1/object/items/${id}/Ilse.webp`, 500)).toBe('storage')
    expect(at(`rest/v1/characters?id=eq.${id}`, 500)).toBe('table/characters')
  })

  it('names no operation it cannot read', () => {
    for (const address of ['nada', 'https://x.test/', 'https://x.test/rest/v1/rpc/Ilse%20'])
      expect(operationOf(address), address).toBeNull()
  })
})

describe('where, on what', () => {
  it('gives the screen without ids, table codes or names', () => {
    for (const [path, place] of [
      ['/', '/'],
      ['/admin', '/admin'],
      [`/campaign/${id}`, '/campaign/:id'],
      [`/campaign/${id}/shops`, '/campaign/:id/shops'],
      [`/campaign/${id}/party/${id}/create`, '/campaign/:id/party/:id/create'],
      ['/unirse/party', '/unirse/:id'],
      ['/unirse/K7PQ2M', '/unirse/:id'],
      ['/glossary/table', '/glossary/:id'],
      [`/library/${id}/items/${id}`, '/library/:id/items/:id'],
      ['/ilse/la-bruja', '/:id/:id'],
    ])
      expect(placeOf(path!), path).toBe(place)
    expect(placeOf(`/${'a/'.repeat(80)}`)).toMatch(/^\/[a-z:/-]{0,100}$/)
    expect(campaignOf(`/campaign/${id}/shops`)).toBe(id)
    expect(campaignOf('/campaign/nada')).toBeNull()
  })

  it('knows the device and the browser from two lists', () => {
    const mac =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/19.0 Safari/605.1.15'
    const phone =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Version/19.0 Mobile/15E148 Safari/604.1'
    const android =
      'Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 Chrome/158.0.0.0 Mobile Safari/537.36'
    expect([deviceOf(mac), browserOf(mac)]).toEqual(['Mac', 'Safari'])
    expect(deviceOf(mac, 5)).toBe('iPad')
    expect([deviceOf(phone), browserOf(phone)]).toEqual(['iPhone', 'Safari'])
    expect(browserOf(phone.replace('Version/19.0', 'CriOS/158.0'))).toBe('Chrome')
    expect([deviceOf(android), browserOf(android)]).toEqual(['Android', 'Chrome'])
    expect(browserOf(android.replace('Chrome', 'SamsungBrowser/28.0 Chrome'))).toBe('Samsung')
    expect(browserOf(`${android} EdgA/158.0`)).toBe('Edge')
    expect([deviceOf(''), browserOf('')]).toEqual(['Other', 'Other'])
  })
})

describe('a part whose file is not there', () => {
  it('names the file without what each build adds', () => {
    expect(fileName('https://rytta.app/assets/shops-Bx12ab_9.js?v=1')).toBe('shops.js')
    expect(fileName('/assets/admin-page-Bx12ab-9.css')).toBe('admin-page.css')
  })

  it('asks for it again, and for the version, before saying anything', async () => {
    const asked: string[] = []
    const answer = (status: number, version: string) =>
      ((input: string) => {
        asked.push(input)
        return Promise.resolve(
          input.includes('version.json')
            ? Response.json({ id: version })
            : new Response(null, { status }),
        )
      }) as typeof fetch
    const lost = new TypeError(
      'Failed to fetch dynamically imported module: https://rytta.app/assets/shops-Bx12ab_9.js',
    )
    await noteIfMissing(lost, '/', answer(200, 'dev'))
    expect(asked).toEqual(['https://rytta.app/assets/shops-Bx12ab_9.js'])
    await noteIfMissing(lost, '/', answer(404, 'another'))
    expect(asked).toHaveLength(3)
    await noteIfMissing(new Error('Importing a module script failed.'), '/', answer(404, 'dev'))
    expect(asked).toHaveLength(3)
    await expect(
      noteIfMissing(lost, '/', () => Promise.reject(new TypeError('Failed to fetch'))),
    ).resolves.toBeUndefined()
  })
})
