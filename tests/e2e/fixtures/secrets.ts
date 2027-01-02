/** RYT-293: what an item hides, for the fake server: the layers under each definition and what was found out. */
export type Face = {
  hidden: boolean
  name: string
  description: string
  translations: Record<string, { name: string; description: string }> | null
  looks: string | null
  value_gp: number | null
  sealed: boolean
  by_rest: boolean
  curse: 'acts' | 'dm' | 'told'
}
type Definition = Record<string, unknown> & { id: string; category: string; revision: number }
type Stack = {
  id: string
  character_id: string
  definition_id: string
  attunement?: string | null
}
type Layer = { next: string; layer: 'identity' | 'curse'; by_rest: boolean; acts: boolean }
type Reveal = {
  id: string
  item_id: string
  character_id: string
  layer: 'identity' | 'curse'
  was: { id: string; name: string; translations: unknown }
  now_id: string
}

const cut = (text: unknown) =>
  String(text ?? '')
    .replace(/(?:^|\n)(?:Curse|Maldición)[.:][\s\S]*$/, '')
    .trim()
const magic = ['attackBonus', 'damageBonus', 'effects', 'attunement', 'bases', 'curse']

export function secretsOf(definitions: Definition[]) {
  const layers = new Map<string, Layer>()
  const add = (definition: Definition, layer: Layer) => {
    definitions.push(definition)
    layers.set(definition.id, layer)
    return definition
  }
  const secrets = {
    layers,
    faces: new Map<string, Face>(),
    sold: [] as { definition_id: string; character_id: string; at: string }[],
    reveals: [] as Reveal[],
    /** Whether the curse of something, told or not, keeps from that. */
    holds(stack: Stack, what: string) {
      let id = stack.definition_id
      while (layers.has(id)) id = layers.get(id)!.next
      const properties = definitions.find((one) => one.id === id)?.properties
      return Boolean(
        (properties as { curse?: { keeps: string[] } } | undefined)?.curse?.keeps.includes(what),
      )
    },
    /** What a truth seems with a face: the layers on top of it, and the last is what is given. */
    hide(truth: Definition, face: Face): Definition {
      let top = truth
      const properties = truth.properties as Record<string, unknown>
      const curse = properties.curse as { as?: { en?: string; es?: string } } | undefined
      if (curse && face.curse !== 'told') {
        const { curse: _, ...rest } = properties
        const texts = truth.translations as Record<string, { description: string }> | null
        top = add(
          {
            ...truth,
            id: crypto.randomUUID(),
            basic_key: null,
            name: curse.as?.es ?? truth.name,
            description: cut(truth.description),
            translations: {
              en: { name: curse.as?.en ?? truth.name, description: cut(texts?.en?.description) },
              es: { name: curse.as?.es ?? truth.name, description: cut(texts?.es?.description) },
            },
            properties: { ...rest, looks: face.looks ?? undefined },
          },
          { next: top.id, layer: 'curse', by_rest: true, acts: face.curse === 'acts' },
        )
      }
      if (!face.hidden) return top
      const plain = Object.fromEntries(
        Object.entries(properties).filter(([key]) => !magic.includes(key)),
      )
      return add(
        {
          ...truth,
          id: crypto.randomUUID(),
          basic_key: null,
          image_path: null,
          name: face.name,
          description: face.description,
          translations: face.translations,
          rarity: 'common',
          value_gp: face.value_gp,
          properties: {
            ...plain,
            ...(truth.category === 'shield' && { acBonus: 2 }),
            ...(face.sealed && { unidentified: true }),
            looks: face.looks ?? undefined,
          },
        },
        { next: top.id, layer: 'identity', by_rest: face.by_rest, acts: true },
      )
    },
    /** Tells the next layer of what a stack is, or all of them, and leaves it to be seen. */
    open(stack: Stack, deep = false) {
      const was = definitions.find((one) => one.id === stack.definition_id)!
      let layer = layers.get(was.id)
      if (!layer) return
      let now = layer.next
      let kind = layer.layer
      while (deep && layers.has(now)) {
        layer = layers.get(now)!
        kind = layer.layer
        now = layer.next
      }
      stack.definition_id = now
      if (stack.attunement === 'study') stack.attunement = null
      secrets.reveals.push({
        id: crypto.randomUUID(),
        item_id: stack.id,
        character_id: stack.character_id,
        layer: kind,
        was: { id: was.id, name: String(was.name), translations: was.translations ?? null },
        now_id: now,
      })
    },
  }
  return secrets
}
