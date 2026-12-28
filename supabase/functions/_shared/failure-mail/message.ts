// RYT-276 (ADR 084): the words of the mail about a new failure. It is for whoever runs Rytta, in
// Spanish, and names nobody: not who it happened to, not the campaign, not what they wrote. Every
// part comes from a closed list or is a date, so there is nothing here that a report could fill.

/** One failure as `failure_mail_claim` hands it over. */
export type MailItem = {
  id: string
  kind: string
  place: string
  device: string
  browser: string
  build: string
  at: string
}
export type Mail = { subject: string; html: string }

export const SITE = 'https://rytta.app'

/** As the application titles each screen (`src/app/document-title.ts`): a test holds them together. */
export const screens: Record<string, string> = {
  '/': 'Mis campañas',
  '/admin': 'Administración',
  '/connect-ai': 'Conectar tu IA',
  '/library': 'Biblioteca de contenido',
  '/oauth/consent': 'Conectar una IA',
  '/privacy': 'Política de privacidad',
  '/terms': 'Condiciones de uso',
  '/unirse': 'Únete a una mesa',
  '/campaign/:id': 'Inicio de la campaña',
  '/campaign/:id/chronicles': 'Crónicas',
  '/campaign/:id/combat': 'Combate',
  '/campaign/:id/glossary': 'Glosario',
  '/campaign/:id/inventory': 'Inventario',
  '/campaign/:id/invite-table': 'Invitación de la mesa',
  '/campaign/:id/members': 'Centro de mando DM',
  '/campaign/:id/next-session': 'Próxima sesión',
  '/campaign/:id/party': 'Grupo',
  '/campaign/:id/party/:id': 'Ficha de personaje',
  '/campaign/:id/party/:id/create': 'Editor de ficha',
  '/campaign/:id/party/roster': 'Mis personajes',
  '/campaign/:id/quests': 'Misiones',
  '/campaign/:id/session': 'Diario de sesión',
  '/campaign/:id/shops': 'Tiendas',
  '/campaign/:id/tabletop': 'Mesa',
  '/campaign/:id/tabletop-table': 'Mesa',
}
/** The name of the nearest screen that has one: an address of its own adds nothing here. */
export function screenOf(place: string): string {
  const parts = place.split('/')
  for (let length = parts.length; length > 1; length -= 1) {
    const name = screens[parts.slice(0, length).join('/')]
    if (name) return name
  }
  return 'una pantalla'
}

const titles: Record<string, (screen: string) => string> = {
  crash: (screen) => `se rompe la pantalla ${screen}`,
  script: (screen) => `algo falla en ${screen}`,
  data: (screen) => `llegan datos que no se entienden en ${screen}`,
  server: (screen) => `el servidor falla en ${screen}`,
  file: (screen) => `falta un archivo en ${screen}`,
}

const devices = new Set(['iPhone', 'iPad', 'Android', 'Windows', 'Mac', 'Linux'])
const browsers = new Set(['Safari', 'Chrome', 'Edge', 'Firefox', 'Samsung'])
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

const day = new Intl.DateTimeFormat('es-ES', {
  timeZone: 'Europe/Madrid',
  dateStyle: 'long',
  timeStyle: 'short',
})
const dateOf = (value: number) => (Number.isFinite(value) ? day.format(value) : 'fecha desconocida')

/** When the build was made: its id ends in the milliseconds in base 36. */
function buildDate(build: string): string | null {
  const tail = /-([0-9a-z]{8,9})$/.exec(build)?.[1]
  return tail ? dateOf(Number.parseInt(tail, 36)) : null
}

export function mailOf(item: MailItem): Mail {
  const screen = screenOf(item.place)
  const told = item.kind === 'told'
  const title = told
    ? `Te cuentan un problema en ${screen}`
    : `Fallo nuevo: ${(titles[item.kind] ?? titles.script!)(screen)}`
  const device = devices.has(item.device) ? item.device : 'otro dispositivo'
  const browser = browsers.has(item.browser) ? item.browser : 'otro navegador'
  const made = buildDate(item.build)
  const facts = [
    `${dateOf(Date.parse(item.at))}, en ${device} con ${browser}.`,
    ...(made ? [`Versión del ${made}.`] : []),
  ]
  const link = `${SITE}/admin?tab=failures${uuid.test(item.id) ? `&failure=${item.id}` : ''}`
  return {
    subject: title,
    html: [
      '<!doctype html><html lang="es"><body style="margin:0;padding:24px;background:#ffffff;color:#1f1f1f;font:16px/1.5 Arial,Helvetica,sans-serif">',
      `<h1 style="margin:0 0 12px;font-size:20px;line-height:1.3">${title}</h1>`,
      ...facts.map((fact) => `<p style="margin:0 0 8px">${fact}</p>`),
      `<p style="margin:16px 0"><a href="${link.replace('&', '&amp;')}" style="color:#8a4514">${told ? 'Leerlo' : 'Ver el fallo'} en Rytta</a></p>`,
      '<p style="margin:24px 0 0;color:#5f6368;font-size:14px">Un correo por fallo nuevo, cinco al día como mucho. Los demás están en Administración.</p>',
      '</body></html>',
    ].join('\n'),
  }
}
