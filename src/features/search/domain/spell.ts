/**
 * What a spell does, from its stat line and its text.
 *
 * A number set apart as a fact is trusted more than prose, so a wrong one is worse than none. The
 * stat line is always safe. What is read out of the text (attack, save, harm, area) is shown only
 * when it cannot mean anything else: the whole text, options included, holds one candidate of that
 * kind, and it stands in the sentence that resolves the spell when it is cast, under no condition.
 * Anything else is left to the text, and so is all of it when the text is not one whose numbers were
 * found to be the same in both languages (`checked`, see checked-spells.ts).
 */
export type SpellStats = {
  time: string
  range: string
  duration: string
  attack?: 'ranged' | 'melee'
}
/** `lead` names one of the spell's options, or what a higher slot adds. */
export type SpellParagraph = { lead: string | null; text: string }
export type SpellEffect = {
  prose: string[]
  /** Characters of the prose up to the end of the sentence that resolves the spell, if any. */
  untilEffect: number
  attack: 'ranged' | 'melee' | null
  save: { ability: string; half: boolean } | null
  damage: string | null
  area: string | null
  range: string
  /** Null for what happens at once. */
  duration: string | null
  /** Null for a plain action. */
  time: string | null
}
type Language = 'es' | 'en'

/** Some texts carry a stray space inside a word ("D estreza", "s alvación"). */
const loose = (...words: string[]) =>
  words.map((word) => [...word.replace(/ /g, '')].join(' ?')).join('|')
const tidy = (words: readonly string[], found: string) =>
  words.find((word) => word.replace(/ /g, '') === found.replace(/ /g, '')) ?? found
const count = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].length

const abilities = {
  es: ['Fuerza', 'Destreza', 'Constitución', 'Inteligencia', 'Sabiduría', 'Carisma'],
  en: ['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma'],
}
const kinds = {
  es: [
    ...['de ácido', 'de frío', 'de fuego', 'de fuerza', 'de relámpago', 'de trueno', 'de veneno'],
    ...['contundente', 'cortante', 'perforante', 'necrótico', 'psíquico', 'radiante'],
  ],
  en: [
    ...['Acid', 'Bludgeoning', 'Cold', 'Fire', 'Force', 'Lightning', 'Necrotic', 'Piercing'],
    ...['Poison', 'Psychic', 'Radiant', 'Slashing', 'Thunder'],
  ],
}
/** Any dice but the d20 of a roll: one more anywhere and none of them is certain. */
const anyDice = /\d*d(?!20\b)\d+/g
const amount = String.raw`(\d+d\d+(?: ?\+ ?\d+)?)`

const words = {
  es: {
    saves: new RegExp(
      `(?<!${loose('ventaja en')} ?(?:las |sus )?)${loose('tirada')} ?s? ?${loose('de salvación de')} ?(${loose(...abilities.es)})`,
      'g',
    ),
    attacks: new RegExp(`ataques? ${loose('de conjuro')}`, 'g'),
    damage: new RegExp(`${amount}(?: de)? daño (${loose(...kinds.es)})(?![\\p{L}]|,? o )`, 'u'),
    flat: /(?<![d\d+] ?)\b\d+ (?:puntos )?de daño/g,
    lasting: /^hasta que (?:termine el conjuro|el conjuro termine),/i,
    seen: /que pued(?:as|an?) (?:ver|oír)/g,
    // When, how often or to whom: what comes before the save, the attack or the dice.
    condition:
      /\b(?:cuando|siempre que|cada vez|primera vez|mientras|hasta que|por cada|cada (?:dardo|rayo)|puedes|puede|si|que fallen?|no voluntari[ao]s?|turnos?|derrumb\w+)\b/iu,
    // The outcome of the roll itself is no condition.
    outcome: /\bsi (?:la |lo )?(?:fallan?|superan?|aciertas?)\b/giu,
    after: /por cada|cada vez|al (?:principio|final) de/i,
    half: /mitad del? (?:daño|ese daño)/,
    halves: /mitad/,
    there:
      /\b(?:en|dentro de|de) (?:esa|esta|ese|este|la|el|dicha|dicho) (?:zona|e ?sfera|cono|cilindro|cubo|línea|área|cuadrado)|\bcentrad[ao]s? en (?:ese|el) punto/,
    // A roll that comes round every turn is not the one of the casting.
    everyTurn: /al (?:principio|final) de cada uno de (?:tus|sus) turnos/i,
    // Nor is the one of an action the spell only allows later.
    allowed: /\bpuede[sn]? (?:usar|emplear|utilizar) una acción/i,
    limit: /exceda|mayor|hasta (?!que)|más grande/,
    repeated: /esos puntos/,
    instant: /^Instant/,
    action: /^Acción$/,
    acts: new RegExp(
      `${loose('tirada de salvación')}|${loose('ataque de conjuro')}|\\d+d(?!20\\b)\\d+`,
    ),
    rolls: new RegExp(`${loose('tirada de salvación')}|${loose('ataque de conjuro')}`),
    somebody: /criatura|objetivo|aliad|enemig/i,
    examples: /^(?:Este )?[Pp]uede ser un|^Por ejemplo|^Cada vez que lances este conjuro, deberás/,
    several: /\b(?:dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\b/i,
  },
  en: {
    saves: new RegExp(
      `(?<!dvantage on (?:[A-Z][a-z]+, )*(?:and )?)\\b(${loose(...abilities.en)}) (?:saving throws?|saves?)\\b`,
      'g',
    ),
    attacks: /spell attacks?/g,
    damage: new RegExp(`${amount} (${loose(...kinds.en)}) damage`, 'u'),
    flat: /(?<![d\d+] ?)\b\d+ (?:[A-Z][a-z]+ )?damage/g,
    lasting: /^until the spell ends,/i,
    seen: /(?:you|who) can (?:see|hear)|\bno sound can\b/g,
    condition:
      /\b(?:when|whenever|each time|first time|while|until|for each|each (?:dart|ray|one)|you can|can|if|unwilling|turns?|collaps\w+)\b/i,
    outcome: /\bon a (?:failed|successful) (?:save|one)\b|\bon a hit\b/gi,
    after: /for (?:each|every)|each time|at the (?:start|end) of/i,
    half: /half as much damage/,
    halves: /\bhalf\b/,
    there:
      /\bin (?:that|the|this) (?:area|Sphere|Cone|Cylinder|Cube|Line|square)\b|\bcentered (?:on that point|there)\b/,
    everyTurn: /at the (?:start|end) of each of (?:your|its|their) turns/i,
    allowed: /\bcan (?:take|use) an? (?:Magic |Bonus )?action/i,
    limit: /no larger|up to|exceed/,
    repeated: /those points/,
    instant: /^Instant/,
    action: /^Action$/,
    acts: /saving throw|spell attack|\d+d(?!20\b)\d+/,
    rolls: /saving throw|spell attack/,
    somebody: /creature|target|ally|allies|enem/i,
    examples:
      /^(?:It|This|The object|The target) can be an? |^For example|^Each time you cast this spell, you must/,
    several: /\b(?:two|three|four|five|six|seven|eight|nine|ten)\b/i,
  },
}

/** What a higher slot or level adds, never an option of the spell. */
const upgrade = /nivel superior|Mejora de truco|Higher-Level|Cantrip Upgrade/
const sentenceEnd = /(?<=[.!?][)”»]?)\s+(?=[\p{Lu}¿¡«“])/u

const metres = String.raw`(\d+(?:,\d+)?) m`
type Shape = [RegExp, (...parts: string[]) => string]
const shapes: { es: Shape[]; en: Shape[] } = {
  es: [
    [
      new RegExp(`cilindro\\b[^.;]{0,40}?de ${metres} de radio y ${metres} de alt\\w+`, 'g'),
      (r, h) => `Cilindro de ${r} m de radio y ${h} m de alto`,
    ],
    [
      new RegExp(`cilindro\\b[^.;]{0,40}?de ${metres} de alt\\w+ y ${metres} de radio`, 'g'),
      (h, r) => `Cilindro de ${r} m de radio y ${h} m de alto`,
    ],
    [
      new RegExp(`esfera\\b[^.;]{0,45}? de ${metres} de radio`, 'g'),
      (r) => `Esfera de ${r} m de radio`,
    ],
    [new RegExp(`propaga en un radio de ${metres}`, 'g'), (r) => `Radio de ${r} m`],
    [new RegExp(`cubo de ${metres} de lado`, 'g'), (side) => `Cubo de ${side} m de lado`],
    [
      new RegExp(`cuadrad[oa]\\b[^.;]{0,15}? de ${metres} de lado`, 'g'),
      (side) => `Cuadrado de ${side} m de lado`,
    ],
    [new RegExp(`cono de ${metres}`, 'g'), (long) => `Cono de ${long} m`],
    [new RegExp(`emanación (?:inmóvil )?de ${metres}`, 'g'), (far) => `Emanación de ${far} m`],
    [
      new RegExp(`línea (?:recta )?de ${metres} de largo y ${metres} de ancho`, 'g'),
      (long, wide) => `Línea de ${long} × ${wide} m`,
    ],
    [
      new RegExp(`línea (?:recta )?de ${metres} de ancho y ${metres} de largo`, 'g'),
      (wide, long) => `Línea de ${long} × ${wide} m`,
    ],
  ],
  en: [
    [
      /(\d+)-foot-radius, (\d+)-foot[- ]?(?:high|tall) Cylinder/g,
      (r, h) => `${r}-foot-radius, ${h}-foot-high Cylinder`,
    ],
    [
      /(\d+)-foot-tall, (\d+)-foot-radius Cylinder/g,
      (h, r) => `${r}-foot-radius, ${h}-foot-high Cylinder`,
    ],
    [/(\d+)-foot-radius Sphere/g, (r) => `${r}-foot-radius Sphere`],
    [/(\d+)-foot (Cube|Cone|Emanation|square)\b/g, (size, shape) => `${size}-foot ${shape}`],
    [/(\d+)-foot-long, (\d+)-foot-wide Line/g, (long, wide) => `${long} × ${wide} foot Line`],
    [/(\d+)-foot-wide, (\d+)-foot-long Line/g, (wide, long) => `${long} × ${wide} foot Line`],
    [
      /Line\b[^.]{0,20}? (\d+) feet long and (\d+) feet wide/g,
      (long, wide) => `${long} × ${wide} foot Line`,
    ],
  ],
}
/** Any other size of something round, square or long: with one of these no area is certain. */
const otherSize = {
  es: /\b(?:esferas?|cilindros?|cubos?|cuadrad[oa]s?|conos?|emanación|línea|radio|círculo|muro)\b[^.;]{0,40}?\d+(?:,\d+)? c?m\b|\d+(?:,\d+)? c?m de (?:diámetro|grosor|ancho|alt\w+|largo|longitud|profundidad)/,
  en: /\d+[- ](?:foot|feet|inch)[- ]?(?:radius|wide|long|high|tall|cube|cone|sphere|square|emanation|line|diameter|thick)|\b(?:radius|Cube|Sphere|Line)\b[^.;]{0,30}?\d+ (?:feet|foot)|\d+ feet (?:long|wide|high|tall|in diameter|on a side)/i,
}

/** The one area of the text and its sentence, or null when there is none or more than one. */
function onlyArea(sentences: readonly string[], language: Language) {
  const found: { at: number; area: string; before: string }[] = []
  const left = sentences.map((sentence, at) =>
    shapes[language].reduce(
      (text, [pattern, say]) =>
        text.replace(pattern, (...match: unknown[]) => {
          const parts = match.slice(1).filter((part) => typeof part === 'string')
          const index = match.find((part) => typeof part === 'number') ?? 0
          found.push({ at, area: say(...parts.slice(0, -1)), before: text.slice(0, index) })
          return ' '
        }),
      sentence,
    ),
  )
  return found.length === 1 && !left.some((text) => otherSize[language].test(text))
    ? found[0]!
    : null
}

export function spellEffect(
  stats: SpellStats,
  paragraphs: readonly SpellParagraph[],
  language: Language,
  checked: boolean,
): SpellEffect {
  const say = words[language]
  const sentencesOf = (text: string) => text.trim().split(sentenceEnd).filter(Boolean)
  const own = paragraphs.flatMap(({ lead, text }) => (lead === null ? sentencesOf(text) : []))
  const everything = paragraphs.flatMap(({ lead, text }) =>
    lead !== null && upgrade.test(lead) ? [] : sentencesOf(text),
  )
  const whole = everything.join(' ')

  const conditional = (text: string) =>
    say.condition.test(text.replace(say.outcome, '').replace(say.seen, ''))
  /** The sentence of the only match in the whole text, when nothing before it sets a condition. */
  const only = (pattern: RegExp) => {
    if (!checked || count(whole, pattern) !== 1) return null
    const at = own.findIndex((sentence) => count(sentence, pattern) === 1)
    if (at === -1) return null
    const [match] = own[at]!.matchAll(pattern)
    const before = own[at]!.slice(0, match!.index)
    const next = own[at]!.slice(match!.index + match![0].length, match!.index + 100)
    if (conditional(before) || say.everyTurn.test(next)) return null
    const previous = own[at - 1] ?? ''
    return say.everyTurn.test(previous) || say.allowed.test(previous) ? null : { at, match: match! }
  }
  const attacked = stats.attack ? only(say.attacks) : null
  const attack = attacked && !say.after.test(own[attacked.at]!) ? stats.attack! : null
  const saved = only(say.saves)

  // The harm is said with the roll or right after it.
  const rolls = [attack && attacked, saved].flatMap((roll) => (roll ? [roll.at] : []))
  const harmful = own.findIndex((sentence) => count(sentence, anyDice) > 0)
  const harm = harmful === -1 ? null : say.damage.exec(own[harmful]!)
  const dealt =
    harm !== null &&
    count(whole, anyDice) === 1 &&
    count(whole, say.flat) === 0 &&
    rolls.some((at) => harmful === at || harmful === at + 1) &&
    !conditional(own[harmful]!.slice(0, harm.index)) &&
    !say.after.test(own[harmful]!.slice(harm.index))
  const outcome = saved ? own.slice(saved.at).join(' ') : ''
  const half = say.half.test(outcome)
  // A half of something else ("half the initial damage") makes the harm a longer story.
  const damage =
    dealt && (half || !say.halves.test(outcome))
      ? `${harm[1]!} ${tidy(kinds[language], harm[2]!)}`
      : null
  const save = saved && {
    ability: tidy(abilities[language], saved.match[1]!),
    half: half && damage !== null,
  }

  // The area is that of whoever has to save, or of a spell that is nothing but its area.
  const place = checked ? onlyArea(everything, language) : null
  const affects =
    place !== null &&
    own[place.at] === everything[place.at] &&
    !say.limit.test(place.before) &&
    !conditional(place.before.replace(say.lasting, '')) &&
    !say.repeated.test(own[place.at]!) &&
    (saved
      ? place.at === saved.at || (place.at < saved.at && say.there.test(own[saved.at]!))
      : place.at === 0 && !say.acts.test(whole))
  const area = affects ? place.area : null

  const instant = say.instant.test(stats.duration)
  // Only a blast opens with how it looks: its harm and how it is dealt stand in the facts, and the
  // text goes straight to who suffers it, when the next sentence says so. Anything else keeps its
  // first sentence, which is what the spell does; so does a blast that opens saying how many.
  const [first = '', ...rest] = own
  const flourish =
    instant &&
    damage !== null &&
    rest.length > 0 &&
    say.acts.test(rest[0]!) &&
    // "It makes a saving throw" needs to know who.
    !/^(?:It|They) /.test(rest[0]!) &&
    !say.acts.test(first) &&
    !say.several.test(first)
  // A list of what it may be aimed at, or what the next casting needs, would push what happens out
  // of the card.
  const told = (flourish ? rest : own).filter(
    (sentence, at) => at === 0 || !say.examples.test(sentence),
  )
  // Nor does the reader need every measure of a web or a wall before what it does to somebody: when
  // all there is between is the thing itself, the text goes on where somebody has to roll.
  const acting = told.findIndex((sentence) => say.rolls.test(sentence))
  const far =
    acting > 1 &&
    told.slice(0, acting).join(' ').length > farAway &&
    !told.slice(1, acting).some((sentence) => say.somebody.test(sentence))
  const prose = far ? [told[0]!, '[…]', ...told.slice(acting)] : told
  const effectAt = prose.findIndex((sentence) => say.rolls.test(sentence))
  const time = stats.time.split(',')[0]!
  return {
    // What a higher slot adds is for the rule itself.
    prose: [
      ...prose,
      ...paragraphs.flatMap(({ lead, text }) =>
        lead === null || upgrade.test(lead) ? [] : [`${lead} ${text}`],
      ),
    ],
    untilEffect: effectAt === -1 ? 0 : prose.slice(0, effectAt + 1).join(' ').length,
    attack,
    save,
    damage,
    area,
    range: stats.range,
    duration: instant ? null : stats.duration,
    time: say.action.test(time) ? null : time,
  }
}
/** About as many characters as the shortest card shows. */
const farAway = 200
