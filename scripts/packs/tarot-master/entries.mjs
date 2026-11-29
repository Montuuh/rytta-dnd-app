// RYT-188: the Tarot Master class for the Rytta Homebrew pack (slug rytta-basics).
// Source: "Tarot Master (5e Class)", D&D Wiki, https://dandwiki.com/wiki/Tarot_Master_(5e_Class),
// GNU Free Documentation License 1.3. English edited for grammar and units; the Spanish is a
// working translation with metric distances. `node scripts/packs/tarot-master/build.mjs` writes the
// import file.

export const source = {
  title: 'Tarot Master (5e Class)',
  url: 'https://dandwiki.com/wiki/Tarot_Master_(5e_Class)',
  license: 'GNU Free Documentation License 1.3',
}

const cls = 'tarot-master'
const page = 1

/** A text in both languages: paragraphs (a string, or [lead, text]), lists and tables. */
const body = (blocks) => {
  const first = blocks.find((block) => typeof block === 'string' || Array.isArray(block))
  const text = typeof first === 'string' ? first : first[1]
  const sentence = text.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? text
  return {
    page,
    summary: sentence.length <= 300 ? sentence : `${sentence.slice(0, 297)}…`,
    blocks: blocks.map((block) =>
      typeof block === 'string'
        ? { t: 'p', x: block }
        : Array.isArray(block)
          ? { t: 'p', lead: block[0], x: block[1] }
          : block,
    ),
  }
}

const feature = (key, en, es, index, textEn, textEs) => ({
  kind: 'feature',
  key,
  name_en: en,
  name_es: es,
  data: {
    index: { id: `feature.${key}`, cat: 'feature', en, es, nl: 1, fc: cls, ...index },
    en: body(textEn),
    es: body(textEs),
  },
})

// ---------------------------------------------------------------------------------------------
// The class

const classEntry = {
  kind: 'class',
  key: cls,
  name_en: 'Tarot Master',
  name_es: 'Maestro del tarot',
  data: {
    index: {
      hitDie: 6,
      saves: ['wis', 'int'],
      skillCount: 3,
      skills: [
        'arcana',
        'history',
        'insight',
        'perception',
        'performance',
        'persuasion',
        'religion',
      ],
      caster: 'none',
      spellAbility: null,
      subclassLevel: 3,
      improvementLevels: [4, 8, 12, 16, 19],
      cantrips: false,
    },
  },
}

const levelTable = (head, rows) => ({ t: 'table', head, rows })
const tableEn = levelTable(
  ['Level', 'Proficiency Bonus', 'Features'],
  [
    ['1st', '+2', 'Tarot Cards, Burn'],
    ['2nd', '+2', 'Major Arcana'],
    ['3rd', '+2', 'Minor Selection'],
    ['4th', '+2', 'Ability Score Improvement'],
    ['5th', '+3', 'Extra Play, Share the Fate'],
    ['6th', '+3', 'Minor Selection feature'],
    ['7th', '+3', 'Slow Burn'],
    ['8th', '+3', 'Ability Score Improvement'],
    ['9th', '+4', 'Forced Shuffle'],
    ['10th', '+4', 'Minor Selection feature'],
    ['11th', '+4', 'Redraw'],
    ['12th', '+4', 'Ability Score Improvement'],
    ['13th', '+5', 'Efficient Burn'],
    ['14th', '+5', 'Minor Selection feature'],
    ['15th', '+5', 'Major Master'],
    ['16th', '+5', 'Ability Score Improvement'],
    ['17th', '+6', 'Minor Distinction'],
    ['18th', '+6', 'Extra Play (three cards)'],
    ['19th', '+6', 'Ability Score Improvement'],
    ['20th', '+6', 'Master of Fate'],
  ],
)
const tableEs = levelTable(
  ['Nivel', 'Bonificador por competencia', 'Rasgos'],
  [
    ['1', '+2', 'Cartas del tarot, Quemar'],
    ['2', '+2', 'Arcanos mayores'],
    ['3', '+2', 'Elección menor'],
    ['4', '+2', 'Mejora de característica'],
    ['5', '+3', 'Jugada adicional, Compartir el destino'],
    ['6', '+3', 'Rasgo de elección menor'],
    ['7', '+3', 'Quema lenta'],
    ['8', '+3', 'Mejora de característica'],
    ['9', '+4', 'Barajado forzado'],
    ['10', '+4', 'Rasgo de elección menor'],
    ['11', '+4', 'Volver a robar'],
    ['12', '+4', 'Mejora de característica'],
    ['13', '+5', 'Quema eficiente'],
    ['14', '+5', 'Rasgo de elección menor'],
    ['15', '+5', 'Maestría mayor'],
    ['16', '+5', 'Mejora de característica'],
    ['17', '+6', 'Distinción menor'],
    ['18', '+6', 'Jugada adicional (tres cartas)'],
    ['19', '+6', 'Mejora de característica'],
    ['20', '+6', 'Señor del destino'],
  ],
)

const f = (key, en, es, lv, textEn, textEs) =>
  feature(`${cls}-${key}`, en, es, { lv }, textEn, textEs)

const classFeatures = [
  f(
    'tarot-master-traits',
    'Tarot Master Traits',
    'Rasgos del maestro del tarot',
    1,
    [
      'Fate speaks through your cards. You read it, bend it and, in time, choose it. Wisdom should be your highest ability score, followed by Charisma; the sage background suits you.',
      [
        'Hit points.',
        'Hit die d6. 6 + your Constitution modifier at 1st level; 1d6 (or 4) + your Constitution modifier for each level after 1st.',
      ],
      [
        'Proficiencies.',
        'Armor: none. Weapons: none. Tools: cards (playing cards, magic cards and the like). Saving throws: Wisdom and Intelligence. Skills: choose three from Arcana, History, Insight, Perception, Performance, Persuasion and Religion.',
      ],
      [
        'Equipment.',
        'A tarot deck, in addition to the equipment of your background. With starting wealth instead, you have 5d4 × 10 gp.',
      ],
      [
        'Multiclassing.',
        'You need Wisdom 15 to multiclass into the Tarot Master, and you gain proficiency with cards.',
      ],
      tableEn,
    ],
    [
      'El destino habla a través de tus cartas. Tú lo lees, lo tuerces y, con el tiempo, lo eliges. La Sabiduría debería ser tu característica más alta, seguida del Carisma; el trasfondo de sabio te encaja.',
      [
        'Puntos de golpe.',
        'Dado de golpe d6. 6 + tu modificador por Constitución a nivel 1; 1d6 (o 4) + tu modificador por Constitución por cada nivel a partir del 1.',
      ],
      [
        'Competencias.',
        'Armaduras: ninguna. Armas: ninguna. Herramientas: cartas (naipes, cartas mágicas y similares). Tiradas de salvación: Sabiduría e Inteligencia. Habilidades: elige tres entre Conocimiento Arcano, Historia, Perspicacia, Percepción, Interpretación, Persuasión y Religión.',
      ],
      [
        'Equipo.',
        'Una baraja de tarot, además del equipo de tu trasfondo. Si usas la riqueza inicial, tienes 5d4 × 10 po.',
      ],
      [
        'Multiclase.',
        'Necesitas Sabiduría 15 para multiclasear como maestro del tarot y obtienes competencia con las cartas.',
      ],
      tableEs,
    ],
  ),
  f(
    'tarot-cards',
    'Tarot Cards',
    'Cartas del tarot',
    1,
    [
      'You carry a full tarot deck that powers your abilities and your divination, with four suits that differ from a common deck: swords become Strength, wands become Intelligence, chalices become Wisdom and pentacles become Charisma. Strength serves in combat, Intelligence in manipulation, Wisdom in prophecy and Charisma in utility.',
      'Like any good card game, you play from a hand. Your hand limit equals your Tarot Master level. At the end of a long rest, shuffle the deck and draw cards up to your hand limit.',
      'As an action, you draw a card (or trade one if your hand is full) and play a card. A card that leaves your hand is spent unless a rule says otherwise. Once every card has been used, you can reshuffle the spent cards as a free action; when you shuffle this way, draw half your hand size, rounded up.',
      {
        t: 'table',
        caption: 'Key terms',
        head: ['Term', 'Meaning'],
        rows: [
          ['Deck', 'The cards that remain face down in a pile.'],
          ['Hand', 'The cards you can see and play at any time.'],
          ['Hand size', 'How many cards are in your hand now.'],
          ['Hand limit', 'The most cards your hand can hold.'],
          ['Draw', 'Take the top card of the deck and add it to your hand.'],
          ['Play', 'Activate the card’s effect, then put it in the spent pile.'],
          [
            'Trade',
            'With your hand at its limit, draw a card, then put a card from your hand in the spent pile.',
          ],
          ['Spent', 'A face-up pile; spent cards go back into the deck whenever it is shuffled.'],
          [
            'Discard',
            'A separate face-up pile; discarded cards cannot return to the deck until your next short rest.',
          ],
          ['Remove', 'Put the removed cards in the spent pile.'],
        ],
      },
    ],
    [
      'Llevas una baraja de tarot completa que alimenta tus habilidades y tu adivinación, con cuatro palos distintos de los de una baraja corriente: las espadas son Fuerza, los bastos son Inteligencia, las copas son Sabiduría y los oros son Carisma. La Fuerza sirve en combate, la Inteligencia para manipular, la Sabiduría para profetizar y el Carisma para salir de cualquier apuro.',
      'Como en todo buen juego de cartas, juegas desde una mano. Tu límite de mano es igual a tu nivel de maestro del tarot. Al final de un descanso largo, baraja el mazo y roba cartas hasta tu límite de mano.',
      'Como acción, robas una carta (o cambias una si tienes la mano llena) y juegas una carta. Una carta que sale de tu mano queda gastada salvo que una regla diga otra cosa. Cuando hayas usado todas las cartas, puedes volver a barajar las gastadas como acción gratuita; al barajar así, roba la mitad de tu tamaño de mano, redondeando hacia arriba.',
      {
        t: 'table',
        caption: 'Términos clave',
        head: ['Término', 'Significado'],
        rows: [
          ['Mazo', 'Las cartas que quedan boca abajo en un montón.'],
          ['Mano', 'Las cartas que puedes ver y jugar en cualquier momento.'],
          ['Tamaño de mano', 'Cuántas cartas tienes ahora en la mano.'],
          ['Límite de mano', 'El máximo de cartas que puede tener tu mano.'],
          ['Robar', 'Coger la carta superior del mazo y añadirla a tu mano.'],
          ['Jugar', 'Activar el efecto de la carta y ponerla después en el montón de gastadas.'],
          [
            'Cambiar',
            'Con la mano en su límite, robar una carta y poner después una carta de tu mano en el montón de gastadas.',
          ],
          [
            'Gastada',
            'Un montón boca arriba; las cartas gastadas vuelven al mazo siempre que se baraja.',
          ],
          [
            'Descartada',
            'Otro montón boca arriba; las cartas descartadas no vuelven al mazo hasta tu siguiente descanso corto.',
          ],
          ['Retirar', 'Poner las cartas retiradas en el montón de gastadas.'],
        ],
      },
    ],
  ),
  f(
    'burn',
    'Burn',
    'Quemar',
    1,
    [
      'Fate isn’t always kind to you, but you can still make the best of it. As an action, you can burn any number of cards in your hand. For each burned card, deal 1d4 + 1 damage to a target you can see, or add +2 to a roll outside combat.',
      'After burning cards, draw cards equal to half the number of cards burned, rounded down. Burned cards are spent.',
    ],
    [
      'El destino no siempre es amable contigo, pero aun así puedes sacarle partido. Como acción, puedes quemar cualquier número de cartas de tu mano. Por cada carta quemada, infliges 1d4 + 1 de daño a un objetivo que puedas ver, o sumas +2 a una tirada fuera de combate.',
      'Después de quemar, roba tantas cartas como la mitad de las quemadas, redondeando hacia abajo. Las cartas quemadas quedan gastadas.',
    ],
  ),
  f(
    'major-arcana',
    'Major Arcana',
    'Arcanos mayores',
    2,
    [
      'You draw power from the major arcana. These cards hold great power but must be used with discretion, as they make no distinction between friend and foe.',
      'At the end of a long rest, draw two major arcana at random from the 22. At any time, as a free action, you can activate one of them. The card cannot be thrown or activated at a distance, so you are always caught in its effect. You can activate one major arcana per long rest; the next long rest replaces the cards you drew.',
      'At 15th level, you draw three and can activate two per long rest.',
      [
        'Rytta rule.',
        'The original class lets you choose one major arcana; in Rytta you draw them at random.',
      ],
    ],
    [
      'Obtienes poder de los arcanos mayores. Estas cartas encierran un gran poder, pero deben usarse con cuidado, porque no distinguen entre amigos y enemigos.',
      'Al final de un descanso largo, roba dos arcanos mayores al azar de entre los 22. En cualquier momento, como acción gratuita, puedes activar uno de ellos. La carta no puede lanzarse ni activarse a distancia, así que siempre quedas dentro de su efecto. Puedes activar un arcano mayor por descanso largo; el siguiente descanso largo sustituye las cartas robadas.',
      'A nivel 15, robas tres y puedes activar dos por descanso largo.',
      [
        'Regla de Rytta.',
        'La clase original te deja elegir un arcano mayor; en Rytta se roban al azar.',
      ],
    ],
  ),
  f(
    'minor-selection',
    'Minor Selection',
    'Elección menor',
    3,
    [
      'You choose a suit: Strength, Intelligence, Wisdom or Charisma. Your choice grants you features at 3rd level and again at 6th, 10th and 14th level.',
    ],
    [
      'Eliges un palo: Fuerza, Inteligencia, Sabiduría o Carisma. Tu elección te da rasgos a nivel 3 y de nuevo a los niveles 6, 10 y 14.',
    ],
  ),
  f(
    'ability-score-improvement',
    'Ability Score Improvement',
    'Mejora de característica',
    4,
    [
      'When you reach 4th level, and again at 8th, 12th, 16th and 19th level, you can increase one ability score of your choice by 2, or two ability scores of your choice by 1. As normal, you can’t increase an ability score above 20 using this feature.',
    ],
    [
      'Al alcanzar el nivel 4, y de nuevo a los niveles 8, 12, 16 y 19, puedes aumentar en 2 una puntuación de característica de tu elección, o en 1 dos puntuaciones de característica de tu elección. Como es habitual, no puedes superar 20 con este rasgo.',
    ],
  ),
  f(
    'extra-play',
    'Extra Play',
    'Jugada adicional',
    5,
    ['As part of your action, you can draw and play two cards instead of one.'],
    ['Como parte de tu acción, puedes robar y jugar dos cartas en lugar de una.'],
  ),
  f(
    'share-the-fate',
    'Share the Fate',
    'Compartir el destino',
    5,
    [
      'You have learned to pass your abilities on to your allies. Cards that normally affect only you can instead affect an ally you can touch.',
    ],
    [
      'Has aprendido a transmitir tus habilidades a tus aliados. Las cartas que normalmente solo te afectan a ti pueden afectar en su lugar a un aliado al que puedas tocar.',
    ],
  ),
  f(
    'slow-burn',
    'Slow Burn',
    'Quema lenta',
    7,
    [
      'You have learned to save sacrificed cards for later. When you burn a card, instead of dealing damage you can store it in your reservoir. The reservoir holds up to half your Tarot Master level (rounded down) in uses until a short rest, and you can spend any number of uses in a single action.',
    ],
    [
      'Has aprendido a guardar las cartas sacrificadas para más tarde. Cuando quemas una carta, en lugar de infligir daño puedes guardarla en tu reserva. La reserva admite hasta la mitad de tu nivel de maestro del tarot (redondeando hacia abajo) en usos hasta un descanso corto, y puedes gastar cualquier número de usos en una sola acción.',
    ],
  ),
  f(
    'forced-shuffle',
    'Forced Shuffle',
    'Barajado forzado',
    9,
    [
      'You have learned to toy with fate. As a bonus action, you can shuffle your hand and your spent cards into the deck, then draw cards equal to half your hand limit. You can use this feature a number of times equal to your Wisdom modifier per long rest.',
    ],
    [
      'Has aprendido a jugar con el destino. Como acción adicional, puedes barajar tu mano y tus cartas gastadas en el mazo y después robar tantas cartas como la mitad de tu límite de mano. Puedes usar este rasgo tantas veces como tu modificador por Sabiduría por descanso largo.',
    ],
  ),
  f(
    'redraw',
    'Redraw',
    'Volver a robar',
    11,
    [
      'Fate often comes when least expected; you have learned to delay it. As a bonus action, you can draw any number of cards and add them to your hand, then discard the same number of cards. You can use this feature a number of times equal to your Wisdom modifier per long rest.',
    ],
    [
      'El destino suele llegar cuando menos se espera; tú has aprendido a retrasarlo. Como acción adicional, puedes robar cualquier número de cartas y añadirlas a tu mano, y después descartar el mismo número de cartas. Puedes usar este rasgo tantas veces como tu modificador por Sabiduría por descanso largo.',
    ],
  ),
  f(
    'efficient-burn',
    'Efficient Burn',
    'Quema eficiente',
    13,
    [
      'You have burned so many cards that you draw more power from each one. Burn now deals 2d4 + 2 damage per burned card, or adds +3 per burned card to a roll outside combat.',
    ],
    [
      'Has quemado tantas cartas que sacas más poder de cada una. Quemar inflige ahora 2d4 + 2 de daño por carta quemada, o suma +3 por carta quemada a una tirada fuera de combate.',
    ],
  ),
  f(
    'major-master',
    'Major Master',
    'Maestría mayor',
    15,
    [
      'At the end of a long rest you draw three major arcana instead of two, and you can activate two of them per long rest.',
    ],
    [
      'Al final de un descanso largo robas tres arcanos mayores en lugar de dos y puedes activar dos de ellos por descanso largo.',
    ],
  ),
  f(
    'minor-distinction',
    'Minor Distinction',
    'Distinción menor',
    17,
    [
      'Fate begins to bend to your will. Your deck splits into its four suits, and you can choose which suit to draw from. You can still draw from them combined if you wish.',
    ],
    [
      'El destino empieza a doblegarse a tu voluntad. Tu mazo se divide en sus cuatro palos y puedes elegir de cuál robar. Si quieres, puedes seguir robando de todos ellos juntos.',
    ],
  ),
  f(
    'extra-play-three',
    'Extra Play (three cards)',
    'Jugada adicional (tres cartas)',
    18,
    ['As part of your action, you can draw and play three cards instead of two.'],
    ['Como parte de tu acción, puedes robar y jugar tres cartas en lugar de dos.'],
  ),
  f(
    'master-of-fate',
    'Master of Fate',
    'Señor del destino',
    20,
    [
      'You have taken fate into your own hands. As a free action, for 1 minute, you can simply choose which card you draw. Such a feat draws so much power that it permanently reduces your lifespan by one year per card drawn this way, and you cannot attempt it again for 7 days.',
    ],
    [
      'Has tomado el destino en tus manos. Como acción gratuita, durante 1 minuto, puedes elegir sin más qué carta robas. Semejante hazaña consume tanto poder que reduce tu esperanza de vida de forma permanente en un año por cada carta robada así, y no puedes volver a intentarlo hasta pasados 7 días.',
    ],
  ),
]

// ---------------------------------------------------------------------------------------------
// The four suits (Minor Selection)

export const suits = [
  { key: 'strength', en: 'Strength', es: 'Fuerza' },
  { key: 'intelligence', en: 'Intelligence', es: 'Inteligencia' },
  { key: 'wisdom', en: 'Wisdom', es: 'Sabiduría' },
  { key: 'charisma', en: 'Charisma', es: 'Carisma' },
]
const subclassKey = (suit) => `${suit}-suit`

const subclasses = suits.map((suit) => ({
  kind: 'subclass',
  key: subclassKey(suit.key),
  name_en: `Suit of ${suit.en}`,
  name_es: `Palo de ${suit.es}`,
  data: { index: { class: cls } },
}))

const s = (suit, key, en, es, lv, textEn, textEs) =>
  feature(
    `${cls}-${subclassKey(suit)}-${key}`,
    en,
    es,
    { lv, sb: subclassKey(suit) },
    textEn,
    textEs,
  )

const focus = (suit) => {
  const { en, es } = suits.find((item) => item.key === suit)
  return s(
    suit,
    `${suit}-focus`,
    `${en} Focus`,
    `Enfoque de ${es}`,
    3,
    [`Once per turn, when you play a ${en} card, you can play another card.`],
    [`Una vez por turno, cuando juegas una carta de ${es}, puedes jugar otra carta.`],
  )
}
const trueSuit = (suit, rest) => {
  const { en, es } = suits.find((item) => item.key === suit)
  return s(
    suit,
    `true-${suit}`,
    `True ${en}`,
    `${es} verdadera`,
    14,
    [
      `At the end of a short rest, you can remove cards that are not ${en} cards from the deck, improving your odds of drawing ${en} cards. You can remove any number of cards this way, and you cannot get them back until a ${rest === 'either' ? 'short or long' : 'short'} rest.`,
    ],
    [
      `Al final de un descanso corto, puedes retirar del mazo cartas que no sean de ${es}, para mejorar tus probabilidades de robar cartas de ${es}. Puedes retirar cualquier número de cartas así y no puedes recuperarlas hasta un descanso ${rest === 'either' ? 'corto o largo' : 'corto'}.`,
    ],
  )
}

const subclassFeatures = [
  s(
    'strength',
    'overview',
    'Suit of Strength',
    'Palo de Fuerza',
    3,
    [
      'Fate holds a lot of power, and that is something you can get behind. There isn’t much need for fancy tricks if your enemies are dead.',
    ],
    [
      'El destino encierra mucho poder, y eso te convence. No hacen falta grandes florituras si tus enemigos están muertos.',
    ],
  ),
  focus('strength'),
  s(
    'strength',
    'hocless-pocless',
    'Hocless Pocless',
    'Sin abracadabra',
    6,
    [
      'Why use magic? Instead of burning cards, you can throw them. Make an attack roll with your proficiency bonus and Wisdom modifier. On a hit, the card deals 1d6 + your Wisdom modifier damage. At 13th level, the damage becomes 2d6 + your Wisdom modifier.',
    ],
    [
      '¿Para qué usar magia? En lugar de quemar cartas, puedes lanzarlas. Haz una tirada de ataque con tu bonificador por competencia y tu modificador por Sabiduría. Si impacta, la carta inflige 1d6 + tu modificador por Sabiduría de daño. A nivel 13, el daño pasa a ser 2d6 + tu modificador por Sabiduría.',
    ],
  ),
  s(
    'strength',
    'hocus-pocus',
    'Hocus Pocus',
    'Abracadabra',
    6,
    ['Your Strength cards count as silvered and adamantine for overcoming resistances.'],
    ['Tus cartas de Fuerza cuentan como plateadas y de adamantina para superar resistencias.'],
  ),
  s(
    'strength',
    'bulky-creations',
    'Bulky Creations',
    'Creaciones robustas',
    10,
    [
      'Your weapons pack an extra punch. Every damage die of an attack made with a basic weapon card is one size larger: d4 becomes d6, d6 becomes d8, d8 becomes d10, d10 becomes d12 and d12 becomes 2d8.',
    ],
    [
      'Tus armas golpean con más fuerza. Cada dado de daño de un ataque hecho con una carta de arma básica sube un tamaño: d4 pasa a d6, d6 a d8, d8 a d10, d10 a d12 y d12 a 2d8.',
    ],
  ),
  trueSuit('strength', 'either'),
  s(
    'intelligence',
    'overview',
    'Suit of Intelligence',
    'Palo de Inteligencia',
    3,
    [
      'Only a well-learned mind can process fate and manipulate its outcome. You have studied how it works for so long that you have found ways to push it in a favorable direction.',
    ],
    [
      'Solo una mente instruida puede entender el destino y manipular su desenlace. Lo has estudiado tanto tiempo que has encontrado maneras de empujarlo a tu favor.',
    ],
  ),
  focus('intelligence'),
  s(
    'intelligence',
    'team-player',
    'Team Player',
    'Juego en equipo',
    6,
    [
      'You can control the fate of more people at once. Any Intelligence card that affects one creature can now affect two.',
    ],
    [
      'Puedes controlar el destino de más personas a la vez. Cualquier carta de Inteligencia que afecta a una criatura puede afectar ahora a dos.',
    ],
  ),
  s(
    'intelligence',
    'healthy-fate',
    'Healthy Fate',
    'Destino saludable',
    10,
    [
      'You have found ways to see the better outcomes of positive fates. All healing done with Intelligence cards is doubled. You can also burn cards to heal instead of dealing damage, healing double the damage they would have dealt.',
    ],
    [
      'Has encontrado maneras de ver los mejores desenlaces de los destinos favorables. Toda la curación hecha con cartas de Inteligencia se duplica. También puedes quemar cartas para curar en lugar de infligir daño, curando el doble del daño que habrían infligido.',
    ],
  ),
  trueSuit('intelligence', 'short'),
  s(
    'wisdom',
    'overview',
    'Suit of Wisdom',
    'Palo de Sabiduría',
    3,
    [
      'Only the wise can decipher the meaning behind each card, and you have looked deep into each meaning to grasp it fully.',
    ],
    [
      'Solo los sabios descifran el significado de cada carta, y tú has profundizado en cada uno hasta comprenderlo por completo.',
    ],
  ),
  focus('wisdom'),
  s(
    'wisdom',
    'advanced-prophet',
    'Advanced Prophet',
    'Profeta avanzado',
    6,
    ['Any Wisdom card that lets you scry several cards lets you scry one more.'],
    [
      'Cualquier carta de Sabiduría que te permite escudriñar varias cartas te permite escudriñar una más.',
    ],
  ),
  s(
    'wisdom',
    'scry',
    'Scry',
    'Escudriñar',
    10,
    [
      'Your readings of the future rival the best prophets. As an action, add the top X cards of your deck to your hand, where X equals the uses in your burn reservoir. At the end of your next turn, every card drawn this way leaves your hand and is spent. You can use this feature a number of times equal to your Wisdom modifier per short or long rest.',
    ],
    [
      'Tus lecturas del futuro rivalizan con las de los mejores profetas. Como acción, añade a tu mano las X cartas superiores de tu mazo, donde X es igual a los usos de tu reserva de quema. Al final de tu siguiente turno, todas las cartas robadas así salen de tu mano y quedan gastadas. Puedes usar este rasgo tantas veces como tu modificador por Sabiduría por descanso corto o largo.',
    ],
  ),
  trueSuit('wisdom', 'short'),
  s(
    'charisma',
    'overview',
    'Suit of Charisma',
    'Palo de Carisma',
    3,
    [
      'It takes a good deal of charm to convince someone of their future, true or false. Practice has taught you to adapt to any situation.',
    ],
    [
      'Hace falta mucho encanto para convencer a alguien de su futuro, sea verdad o mentira. La práctica te ha enseñado a adaptarte a cualquier situación.',
    ],
  ),
  focus('charisma'),
  s(
    'charisma',
    'extra-utility',
    'Extra Utility',
    'Utilidad adicional',
    6,
    [
      'You make the best of any situation. Any Charisma card with a time limit has that limit doubled.',
    ],
    [
      'Sacas partido de cualquier situación. Cualquier carta de Carisma con un límite de tiempo duplica ese límite.',
    ],
  ),
  s(
    'charisma',
    'utility-belt',
    'Utility Belt',
    'Cinturón de recursos',
    10,
    [
      'Your readings of fate are greatly sharpened. Your hand limit becomes twice your Tarot Master level.',
    ],
    [
      'Tus lecturas del destino se afinan mucho. Tu límite de mano pasa a ser el doble de tu nivel de maestro del tarot.',
    ],
  ),
  trueSuit('charisma', 'short'),
]

// ---------------------------------------------------------------------------------------------
// Minor arcana: 4 suits × 14 ranks. Each card is an option feature of the class (no level).

export const ranks = [
  { key: 'ace', en: 'Ace', es: 'As' },
  { key: '2', en: 'Two', es: 'Dos' },
  { key: '3', en: 'Three', es: 'Tres' },
  { key: '4', en: 'Four', es: 'Cuatro' },
  { key: '5', en: 'Five', es: 'Cinco' },
  { key: '6', en: 'Six', es: 'Seis' },
  { key: '7', en: 'Seven', es: 'Siete' },
  { key: '8', en: 'Eight', es: 'Ocho' },
  { key: '9', en: 'Nine', es: 'Nueve' },
  { key: '10', en: 'Ten', es: 'Diez' },
  { key: 'page', en: 'Page', es: 'Sota' },
  { key: 'knight', en: 'Knight', es: 'Caballero' },
  { key: 'queen', en: 'Queen', es: 'Reina' },
  { key: 'king', en: 'King', es: 'Rey' },
]

const attackEn = 'Make the attack with your proficiency bonus and Wisdom modifier.'
const attackEs = 'Haz el ataque con tu bonificador por competencia y tu modificador por Sabiduría.'
// Rytta ruling (owner, 2026-11-29): the Wisdom modifier also adds to the damage.
const plusEn = (text) => text.replace(/.$/, ', plus your Wisdom modifier.')
const plusEs = (text) => text.replace(/.$/, ', más tu modificador por Sabiduría.')
const weapon = (en, es, dieEn, dieEs) => [
  [
    `You create a spectral ${en} next to your target and attack.`,
    attackEn,
    ['Damage.', plusEn(dieEn)],
  ],
  [`Creas ${es} espectral junto a tu objetivo y atacas.`, attackEs, ['Daño.', plusEs(dieEs)]],
]
const extra = (count) => [
  [
    `On your next draw, draw ${count} cards. At the end of your next turn, remove the cards you did not use.`,
  ],
  [
    `En tu siguiente robo, roba ${count === 'two' ? 'dos' : count === 'three' ? 'tres' : 'cuatro'} cartas. Al final de tu siguiente turno, retira las que no hayas usado.`,
  ],
]

/** [English blocks, Spanish blocks] per suit and rank. */
const minor = {
  strength: {
    ace: [
      [
        'You use one of your target’s attacks against it, with its modifiers and ignoring resistances and immunities.',
      ],
      [
        'Usas uno de los ataques de tu objetivo contra él, con sus modificadores e ignorando resistencias e inmunidades.',
      ],
    ],
    2: weapon('dagger', 'una daga', '1d4 piercing (dagger).', '1d4 perforante (daga).'),
    3: weapon(
      'shortsword',
      'una espada corta',
      '1d6 piercing (shortsword).',
      '1d6 perforante (espada corta).',
    ),
    4: weapon(
      'greatsword',
      'un mandoble',
      '2d6 slashing (greatsword).',
      '2d6 cortante (mandoble).',
    ),
    5: weapon('halberd', 'una alabarda', '1d10 slashing (halberd).', '1d10 cortante (alabarda).'),
    6: weapon(
      'warhammer',
      'un martillo de guerra',
      '1d10 bludgeoning (warhammer, versatile).',
      '1d10 contundente (martillo de guerra, versátil).',
    ),
    7: weapon('rapier', 'un estoque', '1d8 piercing (rapier).', '1d8 perforante (estoque).'),
    8: weapon(
      'spear',
      'una lanza',
      '1d8 piercing (spear, versatile).',
      '1d8 perforante (lanza, versátil).',
    ),
    9: weapon(
      'battleaxe',
      'un hacha de batalla',
      '1d10 slashing (battleaxe, versatile).',
      '1d10 cortante (hacha de batalla, versátil).',
    ),
    10: [
      [
        'You create two spectral daggers next to your target and attack with both, adding your modifiers to each.',
        attackEn,
        ['Damage.', '1d4 piercing per dagger, plus your Wisdom modifier to each.'],
      ],
      [
        'Creas dos dagas espectrales junto a tu objetivo y atacas con ambas, sumando tus modificadores a cada una.',
        attackEs,
        ['Daño.', '1d4 perforante por daga, más tu modificador por Sabiduría en cada una.'],
      ],
    ],
    page: [
      [
        'You create a spectral longbow and shoot your target. The attack ignores half cover.',
        attackEn,
        ['Damage.', plusEn('1d8 piercing (longbow).')],
      ],
      [
        'Creas un arco largo espectral y disparas a tu objetivo. El ataque ignora la cobertura media.',
        attackEs,
        ['Daño.', plusEs('1d8 perforante (arco largo).')],
      ],
    ],
    knight: [
      ['You create a spectral shield around one ally that fully blocks the next source of damage.'],
      [
        'Creas un escudo espectral alrededor de un aliado que bloquea por completo la siguiente fuente de daño.',
      ],
    ],
    queen: [
      ['You and all your allies have advantage on attacks until the end of your next turn.'],
      [
        'Tú y todos tus aliados tenéis ventaja en los ataques hasta el final de tu siguiente turno.',
      ],
    ],
    king: [
      [
        'You copy one ally’s last attack and attack its target, or the closest target if that one has been defeated, with the ally’s modifiers and bonuses, including extra damage from effects such as Hunter’s Mark or Hex. You can play this card as a reaction.',
      ],
      [
        'Copias el último ataque de un aliado y atacas a su objetivo, o al objetivo más cercano si aquel ha sido derrotado, con los modificadores y bonificadores del aliado, incluido el daño adicional de efectos como Marca del cazador o Maleficio. Puedes jugar esta carta como reacción.',
      ],
    ],
  },
  intelligence: {
    ace: [
      [
        'Pure energy heals all your allies and damages all your enemies for Xd4, where X is half your Tarot Master level, rounded down.',
      ],
      [
        'Una energía pura cura a todos tus aliados y daña a todos tus enemigos por Xd4, donde X es la mitad de tu nivel de maestro del tarot, redondeando hacia abajo.',
      ],
    ],
    2: [
      ['An ally regains hit points equal to your level.'],
      ['Un aliado recupera tantos puntos de golpe como tu nivel.'],
    ],
    3: [
      ['An enemy takes a −1 penalty to its next attack roll.'],
      ['Un enemigo sufre un −1 en su siguiente tirada de ataque.'],
    ],
    4: [
      [
        'The ground trembles beneath your opponent’s feet, reducing its speed to 0 until your next turn.',
      ],
      [
        'El suelo tiembla bajo los pies de tu oponente y su velocidad pasa a 0 hasta tu siguiente turno.',
      ],
    ],
    5: [
      [
        'Difficult terrain in a 20-foot radius centered on you becomes normal terrain. The area moves with you for 1 hour.',
      ],
      [
        'El terreno difícil en un radio de 6 m centrado en ti pasa a ser terreno normal. La zona se mueve contigo durante 1 hora.',
      ],
    ],
    6: [
      ['An ally gains +10 feet of speed until your next turn.'],
      ['Un aliado obtiene +3 m de velocidad hasta tu siguiente turno.'],
    ],
    7: [
      ['You raise a 30-foot earthen wall in a circle around you that lasts for up to 8 hours.'],
      ['Levantas un muro de tierra de 9 m en círculo a tu alrededor que dura hasta 8 horas.'],
    ],
    8: [
      ['You purify or poison any amount of nearby food or drink you can see.'],
      ['Purificas o envenenas cualquier cantidad de comida o bebida cercana que puedas ver.'],
    ],
    9: [
      ['Allies near you gain +5 on every ability check of one type of your choice for 1 minute.'],
      [
        'Los aliados cercanos obtienen +5 en todas las pruebas de característica de un tipo que elijas durante 1 minuto.',
      ],
    ],
    10: [
      ['An ally regains its reaction. You can play this card as a reaction.'],
      ['Un aliado recupera su reacción. Puedes jugar esta carta como reacción.'],
    ],
    page: [
      ['You disorient an enemy, giving it disadvantage on Strength and Dexterity saving throws.'],
      [
        'Desorientas a un enemigo, que tiene desventaja en las tiradas de salvación de Fuerza y Destreza.',
      ],
    ],
    knight: [
      ['You shield an ally, giving it advantage on saving throws against magic.'],
      ['Proteges a un aliado, que tiene ventaja en las tiradas de salvación contra la magia.'],
    ],
    queen: [
      ['All your enemies have disadvantage on attacks until your next turn.'],
      ['Todos tus enemigos tienen desventaja en los ataques hasta tu siguiente turno.'],
    ],
    king: [
      ['You enchant your allies’ basic weapons for 1 minute, making them +2 weapons.'],
      ['Encantas las armas básicas de tus aliados durante 1 minuto y se convierten en armas +2.'],
    ],
  },
  wisdom: {
    ace: [
      ['The next card you play activates twice. Then play a card.'],
      ['La siguiente carta que juegues se activa dos veces. Después, juega una carta.'],
    ],
    2: [
      ['You learn the secrets of an item or a creature.'],
      ['Descubres los secretos de un objeto o de una criatura.'],
    ],
    3: extra('two'),
    4: [
      [
        'On your next draw, draw from the bottom of the deck. With a virtual deck, draw two cards and choose one to remove.',
      ],
      [
        'En tu siguiente robo, roba de la parte inferior del mazo. Con un mazo virtual, roba dos cartas y elige una para retirarla.',
      ],
    ],
    5: [
      ['On your next draw, you can draw two cards, then reshuffle.'],
      ['En tu siguiente robo, puedes robar dos cartas y después volver a barajar.'],
    ],
    6: extra('three'),
    7: [
      ['You learn the resistances and weaknesses of a creature.'],
      ['Descubres las resistencias y debilidades de una criatura.'],
    ],
    8: [
      ['You learn the hit point maximum of a creature.'],
      ['Descubres los puntos de golpe máximos de una criatura.'],
    ],
    9: [
      ['You see an enemy’s next target.'],
      ['Ves cuál será el siguiente objetivo de un enemigo.'],
    ],
    10: extra('four'),
    page: [
      [
        'Look at the next 5 cards of your deck and choose any or all of them. Shuffle the rest back into the deck and place the chosen cards on top in any order.',
      ],
      [
        'Mira las 5 cartas siguientes de tu mazo y elige las que quieras. Baraja el resto de nuevo en el mazo y coloca las elegidas encima en el orden que quieras.',
      ],
    ],
    knight: [
      ['You can discard 2 cards to look at the next 5 cards and play one of them.'],
      ['Puedes descartar 2 cartas para mirar las 5 siguientes y jugar una de ellas.'],
    ],
    queen: [
      ['You read the thoughts of one creature and automatically understand their meaning.'],
      ['Lees los pensamientos de una criatura y entiendes su significado automáticamente.'],
    ],
    king: [
      ['Look at the next 3 cards and play any of them.'],
      ['Mira las 3 cartas siguientes y juega las que quieras de ellas.'],
    ],
  },
  charisma: {
    ace: [
      ['An ally regains one expended spell slot of any level.'],
      ['Un aliado recupera un espacio de conjuro gastado de cualquier nivel.'],
    ],
    2: [
      ['You move up to your speed without provoking opportunity attacks.'],
      ['Te mueves hasta tu velocidad sin provocar ataques de oportunidad.'],
    ],
    3: [
      ['You unlock any locked object, magical or not.'],
      ['Abres cualquier objeto cerrado, mágico o no.'],
    ],
    4: [
      ['You become invisible until the start of your next turn.'],
      ['Te vuelves invisible hasta el inicio de tu siguiente turno.'],
    ],
    5: [
      ['You can see through walls for 1 minute.'],
      ['Puedes ver a través de las paredes durante 1 minuto.'],
    ],
    6: [
      ['You can speak any language for 1 hour.'],
      ['Puedes hablar cualquier idioma durante 1 hora.'],
    ],
    7: [
      ['You have advantage on saving throws against conditions for 1 hour.'],
      ['Tienes ventaja en las tiradas de salvación contra estados durante 1 hora.'],
    ],
    8: [['You become intangible for 1 round.'], ['Te vuelves intangible durante 1 asalto.']],
    9: [
      ['You gain blindsight 60 feet for 1 hour.'],
      ['Obtienes vista ciega de 18 m durante 1 hora.'],
    ],
    10: [
      [
        'You gain a 30-foot speed of a kind of your choice (such as climbing, flying or swimming) for 1 hour.',
      ],
      [
        'Obtienes una velocidad de 9 m del tipo que elijas (por ejemplo, trepando, volando o nadando) durante 1 hora.',
      ],
    ],
    page: [
      [
        'For 1 minute, you can communicate telepathically with anyone on the same plane with whom you have a personal connection.',
      ],
      [
        'Durante 1 minuto, puedes comunicarte telepáticamente con cualquiera del mismo plano con quien tengas un vínculo personal.',
      ],
    ],
    knight: [
      ['You gain immunity to one condition for 1 minute.'],
      ['Obtienes inmunidad a un estado durante 1 minuto.'],
    ],
    queen: [
      ['You give an ally resistance to one non-physical damage type for 1 minute.'],
      ['Das a un aliado resistencia a un tipo de daño no físico durante 1 minuto.'],
    ],
    king: [
      ['You give an ally the benefits of a short rest, then discard this card.'],
      ['Das a un aliado los beneficios de un descanso corto y después descartas esta carta.'],
    ],
  },
}

export const cardKey = (suit, rank) => `${cls}-card-${suit}-${rank}`
const minorCards = suits.flatMap((suit) =>
  ranks.map((rank) => {
    const [textEn, textEs] = minor[suit.key][rank.key]
    const en = `${rank.en} of ${suit.en}`
    const es = `${rank.es} de ${suit.es}`
    return feature(cardKey(suit.key, rank.key), en, es, {}, textEn, textEs)
  }),
)

// ---------------------------------------------------------------------------------------------
// Major arcana, in order from 0 (The Fool) to 21 (The World).

export const majors = [
  [
    'the-fool',
    'The Fool',
    'El Loco',
    'You gain proficiency with a weapon of your choice for the duration. A 100-foot area centered on and attached to you works as an antimagic zone for up to 1 hour. Your cards cannot be used in this area, as they are magical effects.',
    'Mientras dura, obtienes competencia con un arma de tu elección. Una zona de 30 m centrada en ti y que se mueve contigo funciona como un campo antimagia durante hasta 1 hora. Tus cartas no pueden usarse en esa zona, ya que son efectos mágicos.',
  ],
  [
    'the-magician',
    'The Magician',
    'El Mago',
    'Magic floods out from this card in a 50-foot area for up to 1 minute. A spell of 5th level or lower cast in the area doesn’t expend a spell slot, and an innate spell doesn’t expend its use.',
    'La magia brota de esta carta en una zona de 15 m durante hasta 1 minuto. Un conjuro de nivel 5 o inferior lanzado en la zona no gasta espacio de conjuro, y un conjuro innato no gasta su uso.',
  ],
  [
    'the-high-priestess',
    'The High Priestess',
    'La Sacerdotisa',
    'In a 20-foot area, every creature that is down or has been dead for less than an hour is revived, then every creature in the area is fully healed.',
    'En una zona de 6 m, toda criatura caída o que lleve muerta menos de una hora revive, y después todas las criaturas de la zona se curan por completo.',
  ],
  [
    'the-empress',
    'The Empress',
    'La Emperatriz',
    'For 1 minute, attacks in a 50-foot area that count as magical deal double damage, and attacks that don’t deal half damage.',
    'Durante 1 minuto, en una zona de 15 m los ataques que cuentan como mágicos infligen el doble de daño y los que no, la mitad.',
  ],
  [
    'the-emperor',
    'The Emperor',
    'El Emperador',
    'For 1 minute, attacks in a 50-foot area that don’t count as magical deal double damage, and attacks that do deal half damage.',
    'Durante 1 minuto, en una zona de 15 m los ataques que no cuentan como mágicos infligen el doble de daño y los mágicos, la mitad.',
  ],
  [
    'the-hierophant',
    'The Hierophant',
    'El Sumo Sacerdote',
    'Every creature within 50 feet of the card, in an area that moves with it, gains truesight 120 feet for 1 minute.',
    'Todas las criaturas a 15 m o menos de la carta, en una zona que se mueve con ella, obtienen visión verdadera de 36 m durante 1 minuto.',
  ],
  [
    'the-lovers',
    'The Lovers',
    'Los Enamorados',
    'Every creature in a 100-foot area is charmed by every other creature in the area for 1 hour. When the effect ends, the creatures know they were charmed.',
    'Todas las criaturas en una zona de 30 m quedan hechizadas por todas las demás criaturas de la zona durante 1 hora. Cuando el efecto termina, saben que estuvieron hechizadas.',
  ],
  [
    'the-chariot',
    'The Chariot',
    'El Carro',
    'You summon a carriage for 10 (8 inside along the left and right walls, 2 on top in the driver’s seat) and 2 horses. They last until your next long rest.',
    'Invocas un carruaje para 10 (8 dentro, junto a las paredes izquierda y derecha, y 2 arriba en el pescante) y 2 caballos. Duran hasta tu siguiente descanso largo.',
  ],
  [
    'strength',
    'Strength',
    'La Fuerza',
    'Every creature in a 50-foot area gains +10 to attack and damage rolls of physical attacks for 1 minute.',
    'Todas las criaturas en una zona de 15 m obtienen +10 a las tiradas de ataque y de daño de los ataques físicos durante 1 minuto.',
  ],
  [
    'the-hermit',
    'The Hermit',
    'El Ermitaño',
    'For up to 1 hour, a 30-foot area is isolated from the rest of the world. Nothing can see it, interact with it, or move into or out of it.',
    'Durante hasta 1 hora, una zona de 9 m queda aislada del resto del mundo. Nada puede verla, interactuar con ella ni entrar o salir de ella.',
  ],
  [
    'the-wheel-of-fortune',
    'The Wheel of Fortune',
    'La Rueda de la Fortuna',
    'Every creature within 30 feet rolls a d20. Below 10, it loses its next action; above 10, it gains another action on its next turn; on exactly 10, it gains the benefits of a long rest, except the healing.',
    'Todas las criaturas a 9 m o menos tiran 1d20. Con menos de 10, pierden su siguiente acción; con más de 10, obtienen otra acción en su siguiente turno; con un 10 exacto, obtienen los beneficios de un descanso largo, salvo la curación.',
  ],
  [
    'justice',
    'Justice',
    'La Justicia',
    'Until your next turn, damage dealt to any creature within 100 feet is halved, and the attacker takes the other half, ignoring resistances and immunities.',
    'Hasta tu siguiente turno, el daño que recibe cualquier criatura a 30 m o menos se reduce a la mitad, y el atacante recibe la otra mitad, ignorando resistencias e inmunidades.',
  ],
  [
    'the-hanged-man',
    'The Hanged Man',
    'El Colgado',
    'A large tree with dangling ropes springs from the card. Any creature that comes within 50 feet of it is ensnared by the ropes. The tree lasts for 1 minute.',
    'De la carta brota un gran árbol del que cuelgan cuerdas. Cualquier criatura que se acerque a 15 m o menos queda atrapada por las cuerdas. El árbol dura 1 minuto.',
  ],
  [
    'death',
    'Death',
    'La Muerte',
    'A terrible miasma pours out of the card and spreads 20 feet. Every living creature in the area is incapacitated for 1 minute and takes damage equal to your Tarot Master level each round. A creature that drops to 0 hit points in the area turns to smoke and cannot be revived.',
    'Un miasma terrible brota de la carta y se extiende 6 m. Toda criatura viva de la zona queda incapacitada durante 1 minuto y recibe cada asalto tanto daño como tu nivel de maestro del tarot. La criatura que cae a 0 puntos de golpe en la zona se convierte en humo y no puede ser revivida.',
  ],
  [
    'temperance',
    'Temperance',
    'La Templanza',
    'Every creature in a 100-foot area loses the will to fight for 1 hour.',
    'Todas las criaturas en una zona de 30 m pierden las ganas de luchar durante 1 hora.',
  ],
  [
    'the-devil',
    'The Devil',
    'El Diablo',
    'You create a copy of every creature in a 20-foot area. A copy can only make physical attacks and tries to kill its original. The copies are the same as the originals in every way, but have 1 hit point.',
    'Creas una copia de cada criatura en una zona de 6 m. Cada copia solo puede hacer ataques físicos e intenta matar a su original. Las copias son idénticas a los originales en todo, pero tienen 1 punto de golpe.',
  ],
  [
    'the-tower',
    'The Tower',
    'La Torre',
    'Until your next turn, no creature within 100 feet takes damage.',
    'Hasta tu siguiente turno, ninguna criatura a 30 m o menos recibe daño.',
  ],
  [
    'the-star',
    'The Star',
    'La Estrella',
    'A star appears above the card and follows it for 1 hour. Every creature within 50 feet of the star has double speed, a climbing, flying and swimming speed equal to its speed, can speak and breathe where there is no air, and has truesight 30 feet.',
    'Aparece una estrella sobre la carta que la sigue durante 1 hora. Las criaturas a 15 m o menos de la estrella duplican su velocidad, obtienen velocidad trepando, volando y nadando igual a su velocidad, pueden hablar y respirar donde no hay aire y tienen visión verdadera de 9 m.',
  ],
  [
    'the-moon',
    'The Moon',
    'La Luna',
    'A 100-foot area around the card falls into a false night for 1 minute. Every creature in the area becomes drowsy and has disadvantage on every roll for the duration.',
    'Una zona de 30 m alrededor de la carta se sume en una falsa noche durante 1 minuto. Las criaturas de la zona se adormecen y tienen desventaja en todas las tiradas mientras dura.',
  ],
  [
    'the-sun',
    'The Sun',
    'El Sol',
    'A 100-foot area around the card fills with a false daylight for 1 minute. Every creature in the area is filled with energy and has advantage on every roll for the duration.',
    'Una zona de 30 m alrededor de la carta se llena de una falsa luz de día durante 1 minuto. Las criaturas de la zona se llenan de energía y tienen ventaja en todas las tiradas mientras dura.',
  ],
  [
    'judgment',
    'Judgment',
    'El Juicio',
    'Creatures of good alignment within 30 feet glow white, and creatures of evil alignment glow red. A creature has advantage against creatures that glow a different color and disadvantage against creatures that glow the same color.',
    'Las criaturas de alineamiento bueno a 9 m o menos brillan de blanco y las de alineamiento malvado, de rojo. Una criatura tiene ventaja contra las que brillan de otro color y desventaja contra las que brillan del mismo color.',
  ],
  [
    'the-world',
    'The World',
    'El Mundo',
    'Every creature within 50 feet is sent to a demiplane with plenty of food and fresh water. A creature that shows any hostility is shunted out of it. After 1 hour, every creature returns to its original position.',
    'Todas las criaturas a 15 m o menos son enviadas a un semiplano con abundante comida y agua dulce. La criatura que muestra cualquier hostilidad es expulsada de él. Pasada 1 hora, todas vuelven a su posición original.',
  ],
]

export const majorKey = (key) => `${cls}-major-${key}`
const roman = [
  '0',
  'I',
  'II',
  'III',
  'IV',
  'V',
  'VI',
  'VII',
  'VIII',
  'IX',
  'X',
  'XI',
  'XII',
  'XIII',
  'XIV',
  'XV',
  'XVI',
  'XVII',
  'XVIII',
  'XIX',
  'XX',
  'XXI',
]
const majorCards = majors.map(([key, en, es, textEn, textEs], at) =>
  feature(
    majorKey(key),
    en,
    es,
    {},
    [textEn, ['Major arcana ' + roman[at] + '.', 'You are always caught in its effect.']],
    [textEs, ['Arcano mayor ' + roman[at] + '.', 'Siempre quedas dentro de su efecto.']],
  ),
)

// ---------------------------------------------------------------------------------------------
// The deck as an item (starting equipment). Price and weight follow a set of playing cards.

const deck = {
  kind: 'item',
  key: 'tarot-deck',
  name_en: 'Tarot Deck',
  name_es: 'Baraja de tarot',
  data: {
    index: { category: 'tool', icon: 'gift', slot_kind: 'none', weightLb: 0, costCp: 50 },
    en: {
      description:
        'Seventy-eight cards in four suits (Strength, Intelligence, Wisdom and Charisma) and twenty-two major arcana. A Tarot Master draws, plays and burns them. Ability: Wisdom.',
    },
    es: {
      description:
        'Setenta y ocho cartas en cuatro palos (Fuerza, Inteligencia, Sabiduría y Carisma) y veintidós arcanos mayores. Un maestro del tarot las roba, las juega y las quema. Característica: Sabiduría.',
    },
  },
}

export const entries = [
  classEntry,
  ...subclasses,
  ...classFeatures,
  ...subclassFeatures,
  ...minorCards,
  ...majorCards,
  deck,
]

export const contentFile = { format: 'rytta-content', version: 1, entries }
