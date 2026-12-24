import type { cheatPartyEn } from './cheat-party-en'

/** RYT-268: the party on the ruler of difficulties, and what is going on in the fight. */
export const cheatPartyEs = {
  'cheat.party.title': 'El grupo',
  'cheat.party.passive': 'Valor pasivo',
  'cheat.party.dc': 'Dificultad',
  'cheat.party.at': 'CD {{dc}}:',
  'cheat.party.all': 'todo el grupo',
  'cheat.party.nobody': 'nadie',
  'cheat.party.ac': 'CA',
  'cheat.party.spellDc': 'CD de conjuros',
  'cheat.party.noSpells': 'No lanza conjuros',
  'cheat.party.offline': 'Sin conexión: falta el grupo',
  'cheat.party.failed': 'No se ha podido cargar el grupo.',
  'cheat.now.title': 'Ahora',
  'cheat.now.turn': 'Su turno',
  'cheat.now.next': 'Después',
  'cheat.now.all': 'Ver los {{count}}',
} satisfies Record<keyof typeof cheatPartyEn, string>
