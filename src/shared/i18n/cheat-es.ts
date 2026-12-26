import type { cheatEn } from './cheat-en'

/** RYT-268: the DM's cheat sheet. Its rules are not here: they are in the feature's content. */
export const cheatEs = {
  'cheat.title': 'Chuleta',
  'cheat.close': 'Cerrar la chuleta',
  'cheat.leaves': 'Hojas',
  'cheat.whole': 'Entera',
  'cheat.beside': 'Dejarla al lado',
  'cheat.four': 'Las cuatro hojas',
  'cheat.leaf.combat': 'Combate',
  'cheat.leaf.conditions': 'Estados',
  'cheat.leaf.checks': 'Pruebas',
  'cheat.leaf.road': 'Camino',
  'cheat.difficulties': 'Dificultades',
  'cheat.house': 'de la casa',
  'cheat.source': 'Reglas del SRD 5.2.1 · CC\u00a0BY\u00a04.0',
  'cheat.sourceChecks':
    'Reglas del SRD 5.2.1; daño según el nivel, SRD 5.1 en inglés, página {{page}} · CC\u00a0BY\u00a04.0',
  'cheat.loadError': 'No se ha podido cargar la chuleta.',
  'cheat.ruleError': 'No se ha podido cargar el texto de la regla.',
} satisfies Record<keyof typeof cheatEn, string>
