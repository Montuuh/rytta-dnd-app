import type { Line } from './lines'

const line = (key: string, es: [string, string], en: [string, string]): Line => ({
  id: `condition.${key}`,
  entry: `condition.${key}`,
  name: { es: es[0], en: en[0] },
  text: { es: es[1], en: en[1] },
})

/** In Spanish order: `sortedByName` puts them in the reader’s. */
export const conditionLines: Line[] = [
  line(
    'grappled',
    ['Agarrado', 'Velocidad 0. Atacas con desventaja, salvo a quien te agarra. Puede arrastrarte.'],
    [
      'Grappled',
      'Speed 0. Disadvantage on attacks against anyone but the grappler, who can drag you.',
    ],
  ),
  line(
    'restrained',
    ['Apresado', 'Velocidad 0. Te atacan con ventaja; atacas y salvas DES con desventaja.'],
    [
      'Restrained',
      'Speed 0. Attacks against you have Advantage; your attacks and Dex saves have Disadvantage.',
    ],
  ),
  line(
    'frightened',
    [
      'Asustado',
      'Desventaja al atacar y en pruebas de característica mientras veas lo que temes. No puedes acercarte por voluntad propia.',
    ],
    [
      'Frightened',
      'Disadvantage on attacks and ability checks while you can see what you fear. You can’t willingly move closer to it.',
    ],
  ),
  line(
    'stunned',
    ['Aturdido', 'Incapacitado. Fallas las salvaciones de FUE y DES. Te atacan con ventaja.'],
    ['Stunned', 'Incapacitated. You fail Str and Dex saves. Attacks against you have Advantage.'],
  ),
  line(
    'exhaustion',
    [
      'Cansancio',
      'Por nivel: −2 a cada prueba con d20 y −{5} de velocidad. Con 6, mueres. Un descanso largo quita 1.',
    ],
    [
      'Exhaustion',
      'Per level: −2 on every D20 Test and −{5} of Speed. At 6 you die. A Long Rest removes 1.',
    ],
  ),
  line(
    'blinded',
    [
      'Cegado',
      'No ves. Te atacan con ventaja y atacas con desventaja. Fallas las pruebas que dependan de la vista.',
    ],
    [
      'Blinded',
      'You can’t see. Attacks against you have Advantage; your attacks have Disadvantage. You fail checks that need sight.',
    ],
  ),
  line(
    'prone',
    [
      'Derribado',
      'Atacas con desventaja. Te atacan con ventaja a {5} o menos y con desventaja desde más lejos. Levantarte cuesta la mitad de tu velocidad.',
    ],
    [
      'Prone',
      'Your attacks have Disadvantage. Attacks against you have Advantage within {5}, Disadvantage from farther away. Standing up costs half your Speed.',
    ],
  ),
  line(
    'deafened',
    ['Ensordecido', 'No oyes. Fallas las pruebas que dependan del oído.'],
    ['Deafened', 'You can’t hear. You fail checks that need hearing.'],
  ),
  line(
    'poisoned',
    ['Envenenado', 'Desventaja al atacar y en pruebas de característica.'],
    ['Poisoned', 'Disadvantage on attacks and ability checks.'],
  ),
  line(
    'charmed',
    [
      'Hechizado',
      'No puedes atacar ni dañar a quien te hechizó, tampoco con magia. Tiene ventaja en sus pruebas sociales contigo.',
    ],
    [
      'Charmed',
      'You can’t attack or harm whoever charmed you, not even with magic. They have Advantage on social checks with you.',
    ],
  ),
  line(
    'incapacitated',
    [
      'Incapacitado',
      'Sin acciones, acciones adicionales ni reacciones. No puedes hablar y pierdes la concentración.',
    ],
    [
      'Incapacitated',
      'No actions, Bonus Actions or Reactions. You can’t speak, and you lose Concentration.',
    ],
  ),
  line(
    'unconscious',
    [
      'Inconsciente',
      'Incapacitado, derribado, velocidad 0. Fallas las salvaciones de FUE y DES. Te atacan con ventaja; si te dan a {5} o menos, es crítico.',
    ],
    [
      'Unconscious',
      'Incapacitated, Prone, Speed 0. You fail Str and Dex saves. Attacks against you have Advantage; a hit from within {5} is a Critical Hit.',
    ],
  ),
  line(
    'invisible',
    ['Invisible', 'Te atacan con desventaja y atacas con ventaja, salvo si el otro puede verte.'],
    [
      'Invisible',
      'Attacks against you have Disadvantage; your attacks have Advantage, unless the other creature can see you.',
    ],
  ),
  line(
    'paralyzed',
    [
      'Paralizado',
      'Incapacitado, velocidad 0. Fallas las salvaciones de FUE y DES. Te atacan con ventaja; si te dan a {5} o menos, es crítico.',
    ],
    [
      'Paralyzed',
      'Incapacitated, Speed 0. You fail Str and Dex saves. Attacks against you have Advantage; a hit from within {5} is a Critical Hit.',
    ],
  ),
  line(
    'petrified',
    [
      'Petrificado',
      'Incapacitado, velocidad 0. Fallas las salvaciones de FUE y DES. Te atacan con ventaja. Resistes todo el daño.',
    ],
    [
      'Petrified',
      'Incapacitated, Speed 0. You fail Str and Dex saves. Attacks against you have Advantage. You resist all damage.',
    ],
  ),
]
