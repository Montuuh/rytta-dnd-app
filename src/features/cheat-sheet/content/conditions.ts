import type { Line } from './lines'

/** The name, the line and, where it is too long for the whole sheet, the shorter one. */
type Words = [name: string, text: string, glance?: string]

const line = (key: string, es: Words, en: Words): Line => ({
  id: `condition.${key}`,
  entry: `condition.${key}`,
  name: { es: es[0], en: en[0] },
  text: { es: es[1], en: en[1] },
  ...((es[2] ?? en[2]) && { glance: { text: { es: es[2] ?? es[1], en: en[2] ?? en[1] } } }),
})

/** In Spanish order: `sortedByName` puts them in the reader’s. */
export const conditionLines: Line[] = [
  line(
    'grappled',
    [
      'Agarrado',
      'Velocidad 0. Atacas con desventaja, salvo a quien te agarra. Puede arrastrarte.',
      'Velocidad 0. Atacas con desventaja, salvo a quien te agarra.',
    ],
    [
      'Grappled',
      'Speed 0. Disadvantage on attacks against anyone but the grappler, who can drag you.',
      'Speed 0. Disadvantage on attacks except on the grappler.',
    ],
  ),
  line(
    'restrained',
    [
      'Apresado',
      'Velocidad 0. Te atacan con ventaja; atacas y salvas DES con desventaja.',
      'Velocidad 0. Te atacan con ventaja; atacas y salvas DES con desventaja.',
    ],
    [
      'Restrained',
      'Speed 0. Attacks against you have Advantage; your attacks and Dex saves have Disadvantage.',
      'Speed 0. Attacked with Advantage; attack and save Dex with Disadvantage.',
    ],
  ),
  line(
    'frightened',
    [
      'Asustado',
      'Desventaja al atacar y en pruebas de característica mientras veas lo que temes. No puedes acercarte por voluntad propia.',
      'Desventaja al atacar y en pruebas si ves lo que temes. No puedes acercarte.',
    ],
    [
      'Frightened',
      'Disadvantage on attacks and ability checks while you can see what you fear. You can’t willingly move closer to it.',
      'Disadvantage on attacks and checks if you see what you fear. You can’t move closer.',
    ],
  ),
  line(
    'stunned',
    [
      'Aturdido',
      'Incapacitado. Fallas las salvaciones de FUE y DES. Te atacan con ventaja.',
      'Incapacitado. Fallas al salvar FUE/DES. Te atacan con ventaja.',
    ],
    [
      'Stunned',
      'Incapacitated. You fail Str and Dex saves. Attacks against you have Advantage.',
      'Incapacitated. Fail Str/Dex saves. Attacked with Advantage.',
    ],
  ),
  line(
    'exhaustion',
    [
      'Cansancio',
      'Por nivel: −2 a cada prueba con d20 y −{5} de velocidad. Con 6, mueres. Un descanso largo quita 1.',
      'Por nivel: −2 al d20 y −{5} de velocidad. Con 6, mueres.',
    ],
    [
      'Exhaustion',
      'Per level: −2 on every D20 Test and −{5} of Speed. At 6 you die. A Long Rest removes 1.',
      'Per level: −2 to D20 Tests, −{5} of Speed. At 6 you die.',
    ],
  ),
  line(
    'blinded',
    [
      'Cegado',
      'No ves. Te atacan con ventaja y atacas con desventaja. Fallas las pruebas que dependan de la vista.',
      'No ves. Te atacan con ventaja y atacas con desventaja.',
    ],
    [
      'Blinded',
      'You can’t see. Attacks against you have Advantage; your attacks have Disadvantage. You fail checks that need sight.',
      'You can’t see. Attacked with Advantage; attack with Disadvantage.',
    ],
  ),
  line(
    'prone',
    [
      'Derribado',
      'Atacas con desventaja. Te atacan con ventaja a {5} o menos y con desventaja desde más lejos. Levantarte cuesta la mitad de tu velocidad.',
      'Atacas con desventaja. Te atacan con ventaja a {5}; más lejos, con desventaja. Levantarte, media velocidad.',
    ],
    [
      'Prone',
      'Your attacks have Disadvantage. Attacks against you have Advantage within {5}, Disadvantage from farther away. Standing up costs half your Speed.',
      'Attack with Disadvantage. Attacked with Advantage within {5}, otherwise Disadvantage. Half your Speed to stand.',
    ],
  ),
  line(
    'deafened',
    [
      'Ensordecido',
      'No oyes. Fallas las pruebas que dependan del oído.',
      'No oyes: fallas lo que dependa del oído.',
    ],
    [
      'Deafened',
      'You can’t hear. You fail checks that need hearing.',
      'You can’t hear: fail checks that need it.',
    ],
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
      'No atacas ni dañas a quien te hechizó, que tiene ventaja social.',
    ],
    [
      'Charmed',
      'You can’t attack or harm whoever charmed you, not even with magic. They have Advantage on social checks with you.',
      'Can’t attack or harm the charmer, who has Advantage on social checks.',
    ],
  ),
  line(
    'incapacitated',
    [
      'Incapacitado',
      'Sin acciones, acciones adicionales ni reacciones. No puedes hablar y pierdes la concentración.',
      'Sin acciones, adicionales ni reacciones, ni hablar, ni concentración.',
    ],
    [
      'Incapacitated',
      'No actions, Bonus Actions or Reactions. You can’t speak, and you lose Concentration.',
      'No actions, Bonus Actions, Reactions, speech or Concentration.',
    ],
  ),
  line(
    'unconscious',
    [
      'Inconsciente',
      'Incapacitado, derribado, velocidad 0. Fallas las salvaciones de FUE y DES. Te atacan con ventaja; si te dan a {5} o menos, es crítico.',
      'Incapacitado, derribado, velocidad 0. Fallas al salvar FUE/DES. Te atacan con ventaja; a {5}, crítico.',
    ],
    [
      'Unconscious',
      'Incapacitated, Prone, Speed 0. You fail Str and Dex saves. Attacks against you have Advantage; a hit from within {5} is a Critical Hit.',
      'Incapacitated, Prone, Speed 0. Fail Str/Dex saves. Attacked with Advantage; hits within {5} are Critical.',
    ],
  ),
  line(
    'invisible',
    [
      'Invisible',
      'Te atacan con desventaja y atacas con ventaja, salvo si el otro puede verte.',
      'Atacas con ventaja y te atacan con desventaja, salvo si te ven.',
    ],
    [
      'Invisible',
      'Attacks against you have Disadvantage; your attacks have Advantage, unless the other creature can see you.',
      'Attack with Advantage, attacked with Disadvantage, unless seen.',
    ],
  ),
  line(
    'paralyzed',
    [
      'Paralizado',
      'Incapacitado, velocidad 0. Fallas las salvaciones de FUE y DES. Te atacan con ventaja; si te dan a {5} o menos, es crítico.',
      'Incapacitado, velocidad 0. Fallas al salvar FUE/DES. Te atacan con ventaja; a {5}, crítico.',
    ],
    [
      'Paralyzed',
      'Incapacitated, Speed 0. You fail Str and Dex saves. Attacks against you have Advantage; a hit from within {5} is a Critical Hit.',
      'Incapacitated, Speed 0. Fail Str/Dex saves. Attacked with Advantage; hits within {5} are Critical.',
    ],
  ),
  line(
    'petrified',
    [
      'Petrificado',
      'Incapacitado, velocidad 0. Fallas las salvaciones de FUE y DES. Te atacan con ventaja. Resistes todo el daño.',
      'Incapacitado, velocidad 0. Fallas al salvar FUE/DES. Te atacan con ventaja. Resistes todo el daño.',
    ],
    [
      'Petrified',
      'Incapacitated, Speed 0. You fail Str and Dex saves. Attacks against you have Advantage. You resist all damage.',
      'Incapacitated, Speed 0. Fail Str/Dex saves. Attacked with Advantage. Resist all damage.',
    ],
  ),
]
