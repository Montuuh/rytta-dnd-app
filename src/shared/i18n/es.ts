import { charactersEs } from './characters-es'
import { sheetEs } from './sheet-es'
import { inventoryEs } from './inventory-es'
import { wornEs } from './worn-es'
import { secretsEs } from './secrets-es'
import { shopsEs } from './shops-es'
import type { en } from './en'
import { identityEs } from './identity-es'
import { designEs } from './design-es'
import { storeEs } from './store-es'
import { partyEs } from './party-es'
import { settingsEs } from './settings-es'
import { lifecycleEs } from './lifecycle-es'
import { tradesEs } from './trades-es'
import { combatEs } from './combat-es'
import { glossaryEs } from './glossary-es'
import { rosterEs } from './roster-es'
import { bestiaryEs } from './bestiary-es'
import { builderEs } from './builder-es'
import { tabletopEs } from './tabletop-es'
import { panelEs } from './panel-es'
import { restEs } from './rest-es'
import { usernameEs } from './username-es'
import { accountEs } from './account-es'
import { libraryEs } from './library-es'
import { viewerEs } from './viewer-es'
import { legalEs } from './legal-es'
import { adminEs } from './admin-es'
import { adminAiEs } from './admin-ai-es'
import { aiConnectionsEs } from './ai-connections-es'
import { aiImportEs } from './ai-import-es'
import { aiForgeEs } from './ai-forge-es'
import { aiOracleEs } from './ai-oracle-es'
import { questsEs } from './quests-es'
import { chroniclesEs } from './chronicles-es'
import { coverEs } from './cover-es'
import { threadsEs } from './threads-es'
import { bookEs } from './book-es'
import { liveEs } from './live-es'
import { economyEs } from './economy-es'
import { rewardEs } from './reward-es'
import { goldEs } from './gold-es'
import { marketEs } from './market-es'
import { fixEs } from './fix-es'
import { campaignContentEs } from './campaign-content-es'
import { contentChoiceEs } from './content-choice-es'
import { diceEs } from './dice-es'
import { switcherEs } from './switcher-es'
import { levelupEs } from './levelup-es'
import { castEs } from './cast-es'
import { tarotEs } from './tarot-es'
import { joinEs } from './join-es'
import { inviteEs } from './invite-es'
import { activationEs } from './activation-es'
import { startEs } from './start-es'
import { distanceEs } from './distance-es'
import { centreEs } from './centre-es'
import { newsEs } from './news-es'
import { searchEs } from './search-es'
import { nextSessionEs } from './next-session-es'
import { noticesEs } from './notices-es'
import { cartEs } from './cart-es'
import { stashEs } from './stash-es'
import { failuresEs } from './failures-es'
import { showingEs } from './showing-es'
import { cheatEs } from './cheat-es'
import { cheatPartyEs } from './cheat-party-es'
import { cheatMineEs } from './cheat-mine-es'

import { sessionEs } from './session-es'

export const es = {
  ...sessionEs,
  ...activationEs,
  ...startEs,
  ...distanceEs,
  ...centreEs,
  ...newsEs,
  ...searchEs,
  ...nextSessionEs,
  ...noticesEs,
  ...stashEs,
  ...cartEs,
  ...failuresEs,
  ...showingEs,
  ...cheatEs,
  ...cheatPartyEs,
  ...cheatMineEs,
  ...legalEs,
  ...adminEs,
  ...adminAiEs,
  ...aiConnectionsEs,
  ...aiImportEs,
  ...aiForgeEs,
  ...aiOracleEs,
  ...questsEs,
  ...chroniclesEs,
  ...coverEs,
  ...threadsEs,
  ...bookEs,
  ...liveEs,
  ...economyEs,
  ...rewardEs,
  ...goldEs,
  ...marketEs,
  ...fixEs,
  ...campaignContentEs,
  ...contentChoiceEs,
  ...diceEs,
  ...switcherEs,
  ...levelupEs,
  ...castEs,
  ...tarotEs,
  ...joinEs,
  ...inviteEs,
  ...identityEs,
  ...charactersEs,
  ...sheetEs,
  ...inventoryEs,
  ...wornEs,
  ...secretsEs,
  ...shopsEs,
  ...designEs,
  ...storeEs,
  ...partyEs,
  ...settingsEs,
  ...lifecycleEs,
  ...tradesEs,
  ...combatEs,
  ...glossaryEs,
  ...rosterEs,
  ...bestiaryEs,
  ...builderEs,
  ...tabletopEs,
  ...panelEs,
  ...restEs,
  ...usernameEs,
  ...accountEs,
  ...libraryEs,
  ...viewerEs,
  'module.party': 'Grupo',
  'module.inventory': 'Inventario',
  'module.shops': 'Tiendas',
  'module.quests': 'Misiones',
  'module.combat': 'Combate',
  'module.atlas': 'Atlas',
  'module.glossary': 'Glosario',
  'module.memories': 'Recuerdos',
  'module.stronghold': 'Bastión',
  'module.workshop': 'Taller',
  'summary.party': 'Fichas de personaje y recursos gestionados por el DM.',
  'summary.inventory': 'Objetos, equipo, peso y uso con opción de deshacer.',
  'summary.shops': 'Comerciantes descubiertos y compras seguras.',
  'summary.quests': 'Un registro compartido de vuestras historias pendientes.',
  'summary.combat': 'Puntos de golpe e iniciativa a la vista de la mesa.',
  'summary.atlas': 'Lugares, rutas y recursos de viaje.',
  'summary.glossary': 'Consulta reglas y referencias de tu campaña personalizada.',
  'summary.memories': 'Un álbum de momentos memorables.',
  'summary.stronghold': 'La Mano Hundida, su gente y su mantenimiento.',
  'summary.workshop': 'Creación de objetos y relaciones entre personajes para el DM.',
  'nav.main': 'Navegación principal',
  'nav.skip': 'Saltar al contenido',
  'nav.open': 'Abrir navegación',
  'nav.drawer': 'Navegación de Rytta',
  'nav.close': 'Cerrar navegación',
  'nav.adventure': 'TU AVENTURA',
  'nav.settings': 'Ajustes',
  'mode.demo': 'Vista previa · datos de ejemplo',
  'mode.backend': 'Tu mesa',
  'common.back': 'Volver',
  'common.loading': 'Cargando…',
  'common.loadingSlow': 'Está tardando más de lo normal. Recarga o vuelve al inicio.',
  'art.prompt.copy': 'Copiar prompt de arte',
  'art.prompt.copied': 'Prompt copiado. Pégalo en tu generador de imágenes.',
  'art.prompt.failed': 'No se pudo copiar el prompt.',
  'art.prompt.manual': 'No se pudo copiar. Selecciónalo y cópialo a mano:',
  'common.retry': 'Reintentar',
  'common.moveUp': 'Subir',
  'common.moveDown': 'Bajar',
  'common.moveTop': 'Al principio',
  'common.moveBottom': 'Al final',
  'common.movedTo': '«{{name}}», {{position}} de {{count}}',
  'common.storageQuota':
    'El almacenamiento rechazó la subida. Puede que esta campaña haya llenado su espacio: quita imágenes o archivos que ya no necesite y vuelve a intentarlo.',
  'page.notFound': 'Página no encontrada',
  'page.notFoundHelp': 'Esta dirección no existe o ya no está disponible.',
  'page.goCampaign': 'Ir a la campaña',
  'page.goHome': 'Ir al inicio',
  'nav.campaignHome': 'RYTTA {{name}} · Inicio',
  'campaigns.title': 'Tus campañas',
  'campaigns.next': 'La creación de campañas y las invitaciones llegarán con RYT-002.',
  'campaigns.empty': 'No hay campañas disponibles para esta cuenta.',
  'campaigns.unavailable': 'Campañas no disponibles',
  'error.signIn': 'Necesitas iniciar sesión. Las pantallas de acceso están previstas en RYT-001.',
  'error.campaigns':
    'No se pudieron cargar las campañas. Comprueba tu conexión y los permisos de acceso.',
  'error.help': 'Recarga la página. Si sigue fallando, vuelve al inicio e inténtalo de nuevo.',
  'error.home': 'Ir al inicio',
  'error.reload': 'Recargar',
  'part.error': 'No se ha podido abrir esta parte.',
  'part.errorNamed': 'No se ha podido abrir {{name}}.',
  'preferences.language': 'Idioma',
  'preferences.saved': 'Tus preferencias se guardan en este dispositivo.',
  'settings.demo': 'Modo demo',
  'settings.backend': 'Modo Supabase',
  'settings.demoDescription':
    'El contenido de ejemplo es local y de solo lectura. No representa una cuenta, conexión ni progreso guardado.',
  'settings.backendDescription':
    'El inicio de sesión y los miembros de campaña usan tu proyecto Supabase configurado. Los módulos de juego siguen previstos.',
  'settings.connection': 'Configuración del backend: {{status}}.',
  'settings.provided': 'disponible (conexión no verificada)',
  'settings.missing': 'no disponible',
  'settings.docs':
    'Para la configuración local, consulta README.md. El despliegue, los permisos y los planes de entrega están en docs/.',
} satisfies Record<keyof typeof en, string>
