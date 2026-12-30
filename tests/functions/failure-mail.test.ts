import { describe, expect, it, vi } from 'vitest'
import {
  mailOf,
  screenOf,
  type MailItem,
} from '../../supabase/functions/_shared/failure-mail/message.ts'
import { failureMailHandler } from '../../supabase/functions/_shared/failure-mail/serve.ts'

// RYT-276 (ADR 084): the mail about a new failure, with a false database and a false mail service.
const wake = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90'
const id = '5d537803-5a0e-4bb6-9d20-0123456789ab'
const item = (over: Partial<MailItem> = {}): MailItem => ({
  id,
  kind: 'crash',
  place: '/campaign/:id/inventory',
  device: 'iPhone',
  browser: 'Safari',
  build: `cf9ed399e324-${Date.UTC(2026, 11, 26, 11, 30).toString(36)}`,
  at: '2026-12-27T20:14:00Z',
  ...over,
})

describe('the words', () => {
  it('say what fails, where, on what and since which version', () => {
    const { subject, html } = mailOf(item())
    expect(subject).toBe('Fallo nuevo: se rompe la pantalla Inventario')
    // Between the day and the hour, one version of the engine writes a comma and another "a las".
    expect(html).toMatch(/27 de diciembre de 2026(,| a las) 21:14, en iPhone con Safari\./)
    expect(html).toMatch(/Versión del 26 de diciembre de 2026(,| a las) 12:30\./)
    expect(html).toContain(`href="https://rytta.app/admin?tab=failures&amp;failure=${id}"`)
    expect(mailOf(item({ kind: 'told' })).subject).toBe('Te cuentan un problema en Inventario')
  })

  it('take nothing from a report that is not from a closed list', () => {
    const bad = '<img src=x onerror=alert(1)>'
    const { subject, html } = mailOf({
      id: bad,
      kind: bad,
      place: bad,
      device: bad,
      browser: bad,
      build: bad,
      at: bad,
    })
    expect(subject).toBe('Fallo nuevo: algo falla en una pantalla')
    expect(html).not.toContain('<img')
    expect(html).toContain('fecha desconocida, en otro dispositivo con otro navegador.')
    expect(html).toContain('href="https://rytta.app/admin?tab=failures"')
  })

  it('name the nearest screen', () => {
    for (const [place, name] of [
      ['/', 'Mis campañas'],
      ['/campaign/:id', 'Inicio de la campaña'],
      ['/campaign/:id/chronicles/:id/:id', 'Crónicas'],
      ['/campaign/:id/combat/:id/table', 'Combate'],
      ['/unirse/:id', 'Únete a una mesa'],
      ['/:id', 'una pantalla'],
    ])
      expect(screenOf(place!), place).toBe(name)
  })
})

function run(
  claim: unknown,
  options: { mailKey?: string; mail?: () => Promise<Response>; settle?: number } = {},
) {
  const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] =
    []
  const log = vi.fn()
  const handler = failureMailHandler('public', {
    url: 'https://project.supabase.co',
    key: 'sb_secret_TESTKEY',
    mailKey: options.mailKey ?? 'mail-key',
    log,
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({
        url,
        headers: init.headers as Record<string, string>,
        body: JSON.parse(init.body as string) as Record<string, unknown>,
      })
      if (url.includes('brevo'))
        return options.mail?.() ?? Response.json({ messageId: 'x' }, { status: 201 })
      return url.endsWith('claim')
        ? Response.json(claim)
        : new Response(null, { status: options.settle ?? 204 })
    }) as unknown as typeof fetch,
  })
  const ask = (headers: Record<string, string> = { 'x-rytta-push': wake }, method = 'POST') =>
    handler(
      new Request('https://project.supabase.co/functions/v1/failure-mail', { method, headers }),
    )
  return { calls, log, ask }
}

describe('the function', () => {
  it('writes each one to the administrators and says which left', async () => {
    const t = run({
      to: ['boss@example.com'],
      items: [item(), item({ id: id.replace('5d', '6d') })],
    })
    expect((await t.ask()).status).toBe(200)
    expect(t.calls.map(({ url }) => url.split('/').at(-1))).toEqual([
      'failure_mail_claim',
      'email',
      'email',
      'failure_mail_settle',
    ])
    expect(t.calls[1]!.headers['api-key']).toBe('mail-key')
    expect(t.calls[1]!.body).toMatchObject({
      sender: { name: 'Rytta', email: 'no-reply@rytta.app' },
      to: [{ email: 'boss@example.com' }],
      subject: 'Fallo nuevo: se rompe la pantalla Inventario',
    })
    expect(t.calls[3]!.body).toEqual({
      wake_token: wake,
      results: [
        { id, sent: true },
        { id: id.replace('5d', '6d'), sent: true },
      ],
    })
    expect(t.log.mock.calls).toEqual([[{ sent: 2, failed: 0 }]])
  })

  it('gives the mail key to the mail service alone, and the project key to the project', async () => {
    const t = run({ to: ['boss@example.com'], items: [item()] })
    await t.ask()
    for (const { url, headers, body } of t.calls) {
      const said = JSON.stringify([headers, body])
      expect(said.includes('mail-key'), url).toBe(url.startsWith('https://api.brevo.com/'))
      expect(said.includes('sb_secret'), url).toBe(url.startsWith('https://project.supabase.co/'))
    }
  })

  it('says that one did not leave when the service refuses it, is down or there is nobody to write to', async () => {
    for (const mail of [
      () => Promise.resolve(Response.json({ code: 'unauthorized' }, { status: 401 })),
      () => Promise.reject(new TypeError('down')),
    ]) {
      const t = run({ to: ['boss@example.com'], items: [item()] }, { mail })
      expect((await t.ask()).status).toBe(200)
      expect(t.calls.at(-1)!.body.results).toEqual([{ id, sent: false }])
    }
    const nobody = run({ to: [], items: [item()] })
    await nobody.ask()
    expect(nobody.calls.some(({ url }) => url.includes('brevo'))).toBe(false)
    expect(nobody.calls.at(-1)!.body.results).toEqual([{ id, sent: false }])
  })

  it('answers 401 without the wake token, and to one that the database does not know', async () => {
    const t = run(null)
    for (const headers of [{}, { 'x-rytta-push': 'x' }])
      expect((await t.ask(headers as Record<string, string>)).status).toBe(401)
    expect(t.calls).toEqual([])
    expect((await t.ask()).status).toBe(401)
    expect((await t.ask({}, 'GET')).status).toBe(405)
  })

  it('claims nothing without a mail key, and says nothing of what went wrong', async () => {
    const t = run({ to: [], items: [] }, { mailKey: '' })
    expect((await t.ask()).status).toBe(503)
    expect(t.calls).toEqual([])
    const broken = run({ to: ['boss@example.com'], items: [item()] }, { settle: 500 })
    const answer = await broken.ask()
    expect([answer.status, await answer.json()]).toEqual([503, { error: 'unavailable' }])
    expect(broken.log).not.toHaveBeenCalled()
    // Written down twice before giving up, and the mail left once.
    expect(broken.calls.map(({ url }) => url.split('/').at(-1))).toEqual([
      'failure_mail_claim',
      'email',
      'failure_mail_settle',
      'failure_mail_settle',
    ])
  })
})
