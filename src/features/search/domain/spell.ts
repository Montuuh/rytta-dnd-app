/**
 * What a spell does, from its stat line and its text. The numbers are read out of the text because
 * the stat line lacks them: it names every kind of damage the text mentions, also the ones a spell
 * protects from, and an ability also where the target only gets better saves with it.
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
  attack: 'ranged' | 'melee' | null
  /** More than one when the spell's options ask for different ones. */
  save: { abilities: string[]; half: boolean } | null
  damage: string | null
  area: string | null
  range: string
  /** Null for what happens at once. */
  duration: string | null
  /** Null for a plain action. */
  time: string | null
}
type Language = 'es' | 'en'

/** Some texts carry a stray space inside a word ("D estreza"). */
const loose = (words: readonly string[]) => words.map((word) => [...word].join(' ?')).join('|')
const tidy = (words: readonly string[], found: string) =>
  words.find((word) => word.replace(/ /g, '') === found.replace(/ /g, '')) ?? found

const dice = String.raw`(\d+d\d+(?: ?\+ ?\d+)?)`
const metres = String.raw`(\d+(?:,\d+)?) m`

const abilities = {
  es: ['Fuerza', 'Destreza', 'Constitución', 'Inteligencia', 'Sabiduría', 'Carisma'],
  en: ['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma'],
}
const kinds = {
  es: [
    ...['de ácido', 'de frío', 'de fuego', 'de fuerza', 'de relámpago', 'de trueno', 'de veneno'],
    ...['contundente', 'cortante', 'perforante', 'necrótico', 'psíquico', 'radiante'],
    ...['del tipo elegido', 'del tipo que elijas', 'del tipo del espíritu'],
  ],
  en: [
    ...['Acid', 'Bludgeoning', 'Cold', 'Fire', 'Force', 'Lightning', 'Necrotic', 'Piercing'],
    ...['Poison', 'Psychic', 'Radiant', 'Slashing', 'Thunder'],
  ],
}

/** After the first of a list the preposition is dropped: "de ácido, frío o fuego". */
const bare = kinds.es.map((kind) => kind.replace(/^de /, ''))

const words = {
  es: {
    // In the singular: "ventaja en las tiradas de salvación de Destreza" asks for none.
    save: new RegExp(`tirada de salvación de (${loose(abilities.es)})`),
    half: /mitad (?:del?|de es[ea]|de est[ea]) daño|solo (?:sufr|recib)\w+ la mitad|la mitad si/,
    // Dice before the kind, or "una cantidad de daño de fuerza igual a 4d12 más tu modificador".
    damage: new RegExp(
      `${dice}(?: de)? daño (${loose(kinds.es)}|adicional)(, (?:${loose(bare)})| o (?:${loose(bare)}))?|daño (${loose(kinds.es)}) igual a ${dice}( más tu modificador)?`,
      'g',
    ),
    base: new RegExp(`daño base del conjuro es ${dice}`),
    kind: new RegExp(`daño (${loose(kinds.es)})`),
    // Harm that falls on the caster, or on whoever lights the thing, is not what the spell does.
    aside: /\btú sufriréis\b|\bsufrirás\b|\bte causa\b|expuesto a(?:l| un) fuego/,
    either: / o /,
    or: ' o ',
    and: ' y ',
    instant: /^Instant/,
    action: /^Acción$/,
    acts: /tirada de salvación|ataque de conjuro|\d+d\d+/,
    examples: /^(?:Este )?[Pp]uede ser un|^Por ejemplo/,
    count: /\b(?:dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\b/i,
  },
  en: {
    save: new RegExp(`(${loose(abilities.en)}) saving throw\\b`),
    half: /half as much|half the damage|half damage/,
    damage: new RegExp(
      `${dice} (?:(${loose(kinds.en)})(, (?:${loose(kinds.en)})| or (?:${loose(kinds.en)}))?[^.;]{0,60}? )?damage( of the chosen type| of the spirit’s type| of a type you choose)?|(${loose(kinds.en)}) damage equal to ${dice}( plus your)?`,
      'g',
    ),
    base: new RegExp(`base damage is ${dice}`),
    kind: new RegExp(`(${loose(kinds.en)}) damage`),
    aside: /\byou (?:each )?take\b|\bteleporting with you\b|\bdamage to you\b|exposed to fire/,
    either: / or /,
    or: ' or ',
    and: ' and ',
    instant: /^Instant/,
    action: /^Action$/,
    acts: /saving throw|spell attack|\d+d\d+/,
    examples: /^(?:It|This|The object|The target) can be an? |^For example/,
    count: /\b(?:two|three|four|five|six|seven|eight|nine|ten)\b/i,
  },
}

/** What a higher slot or level adds, never an option of the spell. */
const upgrade = /nivel superior|Mejora de truco|Higher-Level|Cantrip Upgrade/
const sentenceEnd = /(?<=[.!?])\s+(?=[\p{Lu}¿¡«“])/u

type Harm = { at: number; harm: string; named: boolean }
function damageIn(sentence: string, language: Language): Harm[] {
  const names = kinds[language]
  return [...sentence.matchAll(words[language].damage)].map((match) => {
    const [, before, ...rest] = match
    // "5d8 de daño de ácido, frío, fuego…": the caster chooses, so no kind is the kind.
    const [kindAfter, listed, chosen, kindBefore, after, bonus] =
      language === 'es' ? [rest[0], rest[1], '', ...rest.slice(2)] : rest
    const any = listed?.startsWith(',') ?? false
    const harm = before
      ? [
          before,
          any || !kindAfter ? '' : ` ${tidy(names, kindAfter)}${listed ?? ''}`,
          chosen ?? '',
        ].join('')
      : `${after} ${tidy(names, kindBefore!)}${bonus ? ' + mod.' : ''}`
    // "1d4 de daño adicional" on its own is a detail, not the harm the spell deals.
    const named = Boolean(any || chosen || kindBefore || (kindAfter && kindAfter !== 'adicional'))
    return { at: match.index, harm, named }
  })
}

function damageOf(
  sentences: readonly string[],
  both: boolean,
  language: Language,
  onlyNamed = false,
): string | null {
  const { aside, either, or, and, base, kind } = words[language]
  const dealing = sentences.flatMap((sentence) => {
    const found = aside.test(sentence)
      ? []
      : damageIn(sentence, language).filter(({ named }) => named || !onlyNamed)
    return found.length > 0 ? [{ sentence, found }] : []
  })
  const [first, second] = dealing
  if (!first) {
    const amount = sentences.map((sentence) => base.exec(sentence)?.[1]).find(Boolean)
    if (!amount) return null
    const what = sentences.map((sentence) => kind.exec(sentence)?.[1]).find(Boolean)
    return what ? `${amount} ${tidy(kinds[language], what)}` : amount
  }
  // An attack that also bursts says its two harms in two sentences.
  if (both && second) return `${first.found[0]!.harm}${and}${second.found[0]!.harm}`
  const [one, other] = first.found
  if (!other || other.harm === one!.harm) return one!.harm
  const between = first.sentence.slice(one!.at, other.at)
  return `${one!.harm}${either.test(between) ? or : and}${other.harm}`
}

type Save = NonNullable<SpellEffect['save']>
function saveIn(sentences: readonly string[], language: Language): Save | null {
  const { save, half } = words[language]
  const at = sentences.findIndex((sentence) => save.test(sentence))
  if (at === -1) return null
  return {
    abilities: [tidy(abilities[language], save.exec(sentences[at]!)![1]!)],
    half: sentences.slice(at).some((sentence) => half.test(sentence)),
  }
}

const areasEs: readonly [RegExp, (...parts: string[]) => string][] = [
  [new RegExp(`esfera\\b[^.;]{0,45}? de ${metres} de radio`), (r) => `Esfera de ${r} m de radio`],
  [
    new RegExp(`cilindro\\b[^.;]{0,40}?de ${metres} de radio y ${metres} de alt`),
    (r, h) => `Cilindro de ${r} m de radio y ${h} m de alto`,
  ],
  [
    new RegExp(`cilindro\\b[^.;]{0,40}?de ${metres} de alt\\w+ y ${metres} de radio`),
    (h, r) => `Cilindro de ${r} m de radio y ${h} m de alto`,
  ],
  [new RegExp(`cubo de (?:hasta )?${metres} de lado`), (side) => `Cubo de ${side} m de lado`],
  [
    new RegExp(`cuadrad[oa]\\b[^.;]{0,15}? de ${metres} de lado`),
    (s) => `Cuadrado de ${s} m de lado`,
  ],
  [new RegExp(`cono de ${metres}`), (long) => `Cono de ${long} m`],
  [new RegExp(`emanación (?:inmóvil )?de ${metres}`), (far) => `Emanación de ${far} m`],
  [
    new RegExp(`línea (?:recta )?de ${metres} de largo y ${metres} de ancho`),
    (long, wide) => `Línea de ${long} × ${wide} m`,
  ],
  [
    new RegExp(`línea (?:recta )?de ${metres} de ancho y ${metres} de largo`),
    (wide, long) => `Línea de ${long} × ${wide} m`,
  ],
  [new RegExp(`(?:propaga en|hasta) un radio de ${metres}`), (r) => `Radio de ${r} m`],
]
const areasEn: readonly [RegExp, (...parts: string[]) => string][] = [
  [
    /(\d+)-foot-radius, (\d+)-foot[- ]?(?:high|tall) Cylinder/,
    (r, h) => `${r}-foot-radius, ${h}-foot-high Cylinder`,
  ],
  [
    /(\d+)-foot-tall, (\d+)-foot-radius Cylinder/,
    (h, r) => `${r}-foot-radius, ${h}-foot-high Cylinder`,
  ],
  [/(\d+)-foot-radius Sphere/, (r) => `${r}-foot-radius Sphere`],
  [/(\d+)-foot (Cube|Cone|Emanation|square)\b/, (size, shape) => `${size}-foot ${shape}`],
  [/(\d+)-foot-long, (\d+)-foot-wide Line/, (long, wide) => `${long} × ${wide} foot Line`],
  [/(\d+)-foot-wide, (\d+)-foot-long Line/, (wide, long) => `${long} × ${wide} foot Line`],
  [/Line\b[^.]{0,20}? (\d+) feet long and (\d+) feet wide/, (l, w) => `${l} × ${w} foot Line`],
  [/spreading to a radius of (\d+) feet/, (r) => `${r}-foot radius`],
]
/** An area is said early; further on, a size is that of something the spell can also do. */
function areaOf(sentences: readonly string[], language: Language): string | null {
  for (const sentence of sentences.slice(0, 3))
    for (const [pattern, say] of language === 'es' ? areasEs : areasEn) {
      const found = pattern.exec(sentence)
      if (found) return say(...found.slice(1).map(String))
    }
  return null
}

export function spellEffect(
  stats: SpellStats,
  paragraphs: readonly SpellParagraph[],
  language: Language,
): SpellEffect {
  const say = words[language]
  const sentencesOf = (text: string) => text.trim().split(sentenceEnd).filter(Boolean)
  const own = paragraphs.flatMap(({ lead, text }) => (lead === null ? sentencesOf(text) : []))
  const options = paragraphs.flatMap(({ lead, text }) =>
    lead === null || upgrade.test(lead) ? [] : [sentencesOf(text)],
  )
  const attack = stats.attack ?? null
  const optional = options.flatMap((option) => saveIn(option, language) ?? [])
  const asked = [...new Set(optional.flatMap((save) => save.abilities))]
  const save =
    saveIn(own, language) ??
    (asked.length > 0
      ? { abilities: asked, half: optional.length === 1 && optional[0]!.half }
      : null)
  const damage =
    damageOf(own, attack !== null && save !== null, language) ??
    // What an option deals counts when somebody has to resist it: a mishap does not.
    (attack !== null || save !== null ? damageOf(options.flat(), false, language, true) : null)
  const instant = say.instant.test(stats.duration)

  // Only a blast opens with how it looks: its harm and how it is dealt stand in the facts, and the
  // text goes straight to who suffers it, when the next sentence says so. Anything else keeps its
  // first sentence, which is what the spell does; so does a blast that opens saying how many.
  const [first = '', ...rest] = own
  const flourish =
    instant &&
    damage !== null &&
    (attack !== null || save !== null) &&
    rest.length > 0 &&
    say.acts.test(rest[0]!) &&
    // "It makes a saving throw" needs to know who.
    !/^(?:It|They) /.test(rest[0]!) &&
    !say.acts.test(first) &&
    !say.count.test(first)
  // A list of what it may be aimed at would push what happens to it out of the card.
  const told = (flourish ? rest : own).filter(
    (sentence, at) => at === 0 || !say.examples.test(sentence),
  )
  const time = stats.time.split(',')[0]!
  return {
    prose: [
      ...told,
      ...paragraphs.flatMap(({ lead, text }) => (lead === null ? [] : [`${lead} ${text}`])),
    ],
    attack,
    save,
    damage,
    area: areaOf(own, language),
    range: stats.range,
    duration: instant ? null : stats.duration,
    time: say.action.test(time) ? null : time,
  }
}
