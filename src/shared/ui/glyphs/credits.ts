// Written by scripts/glyphs/build.mjs. Do not edit.
export type GlyphAuthor = 'carl-olsen' | 'delapouite' | 'lorc' | 'lucasms' | 'sbed' | 'skoll'

export const glyphAuthors: Record<GlyphAuthor, { name: string; link: string | null }> = {
  'carl-olsen': { name: 'Carl Olsen', link: 'https://twitter.com/unstoppableCarl' },
  delapouite: { name: 'Delapouite', link: 'https://delapouite.com' },
  lorc: { name: 'Lorc', link: 'https://lorcblog.blogspot.com' },
  lucasms: { name: 'Lucas', link: null },
  sbed: { name: 'Sbed', link: 'https://opengameart.org/content/95-game-icons' },
  skoll: { name: 'Skoll', link: null },
}

/** Each drawing by the name Rytta gives it: the original's name, its author and its page. */
export const glyphCredits: Record<string, { icon: string; author: GlyphAuthor; link: string }> = {
  'arm-sling': {
    icon: 'arm-sling',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/arm-sling.html',
  },
  blindfold: {
    icon: 'blindfold',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/blindfold.html',
  },
  'crossed-ear': {
    icon: 'hearing-disabled',
    author: 'skoll',
    link: 'https://game-icons.net/1x1/skoll/hearing-disabled.html',
  },
  falling: {
    icon: 'falling',
    author: 'sbed',
    link: 'https://game-icons.net/1x1/sbed/falling.html',
  },
  'grabbing-hand': {
    icon: 'grab',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/grab.html',
  },
  hearts: { icon: 'charm', author: 'lorc', link: 'https://game-icons.net/1x1/lorc/charm.html' },
  jolt: {
    icon: 'skeleton-inside',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/skeleton-inside.html',
  },
  manacles: {
    icon: 'manacles',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/manacles.html',
  },
  'poison-bottle': {
    icon: 'poison-bottle',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/poison-bottle.html',
  },
  'seeing-stars': {
    icon: 'knockout',
    author: 'skoll',
    link: 'https://game-icons.net/1x1/skoll/knockout.html',
  },
  sleep: {
    icon: 'night-sleep',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/night-sleep.html',
  },
  'stone-bust': {
    icon: 'stone-bust',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/stone-bust.html',
  },
  terror: { icon: 'terror', author: 'lorc', link: 'https://game-icons.net/1x1/lorc/terror.html' },
  'tired-eye': {
    icon: 'tired-eye',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/tired-eye.html',
  },
  'unseen-face': {
    icon: 'invisible-face',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/invisible-face.html',
  },
  acid: { icon: 'acid', author: 'sbed', link: 'https://game-icons.net/1x1/sbed/acid.html' },
  'arrow-point': {
    icon: 'broadhead-arrow',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/broadhead-arrow.html',
  },
  'claw-marks': {
    icon: 'claw-slashes',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/claw-slashes.html',
  },
  flame: {
    icon: 'flame',
    author: 'carl-olsen',
    link: 'https://game-icons.net/1x1/carl-olsen/flame.html',
  },
  'half-skull': {
    icon: 'half-dead',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/half-dead.html',
  },
  hammer: {
    icon: 'flat-hammer',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/flat-hammer.html',
  },
  lightning: {
    icon: 'power-lightning',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/power-lightning.html',
  },
  'magic-palm': {
    icon: 'magic-palm',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/magic-palm.html',
  },
  'mind-storm': {
    icon: 'brainstorm',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/brainstorm.html',
  },
  snowflake: {
    icon: 'snowflake-2',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/snowflake-2.html',
  },
  'sound-burst': {
    icon: 'sonic-boom',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/sonic-boom.html',
  },
  sun: { icon: 'sun', author: 'lorc', link: 'https://game-icons.net/1x1/lorc/sun.html' },
  'casting-hand': {
    icon: 'bolt-spell-cast',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/bolt-spell-cast.html',
  },
  'crystal-ball': {
    icon: 'crystal-ball',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/crystal-ball.html',
  },
  gate: {
    icon: 'magic-gate',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/magic-gate.html',
  },
  'heart-key': {
    icon: 'heart-key',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/heart-key.html',
  },
  'rising-hand': {
    icon: 'raise-zombie',
    author: 'skoll',
    link: 'https://game-icons.net/1x1/skoll/raise-zombie.html',
  },
  'split-mask': {
    icon: 'duality-mask',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/duality-mask.html',
  },
  'star-shield': {
    icon: 'magic-shield',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/magic-shield.html',
  },
  transform: {
    icon: 'transform',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/transform.html',
  },
  biceps: {
    icon: 'biceps',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/biceps.html',
  },
  brain: { icon: 'brain', author: 'lorc', link: 'https://game-icons.net/1x1/lorc/brain.html' },
  handstand: {
    icon: 'body-balance',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/body-balance.html',
  },
  heartbeat: {
    icon: 'heart-beats',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/heart-beats.html',
  },
  owl: { icon: 'owl', author: 'lorc', link: 'https://game-icons.net/1x1/lorc/owl.html' },
  speaker: {
    icon: 'public-speaker',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/public-speaker.html',
  },
  'devil-mask': {
    icon: 'devil-mask',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/devil-mask.html',
  },
  dragon: {
    icon: 'dragon-head',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/dragon-head.html',
  },
  'dragon-crest': {
    icon: 'spiked-dragon-head',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/spiked-dragon-head.html',
  },
  fairy: { icon: 'fairy', author: 'lorc', link: 'https://game-icons.net/1x1/lorc/fairy.html' },
  giant: {
    icon: 'giant',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/giant.html',
  },
  golem: {
    icon: 'robot-golem',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/robot-golem.html',
  },
  griffin: {
    icon: 'griffin-symbol',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/griffin-symbol.html',
  },
  haunting: {
    icon: 'haunting',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/haunting.html',
  },
  person: {
    icon: 'character',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/character.html',
  },
  slime: {
    icon: 'slime',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/slime.html',
  },
  tentacles: {
    icon: 'tentacles-skull',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/tentacles-skull.html',
  },
  'twisted-tree': {
    icon: 'evil-tree',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/evil-tree.html',
  },
  whirlwind: {
    icon: 'whirlwind',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/whirlwind.html',
  },
  wings: {
    icon: 'angel-wings',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/angel-wings.html',
  },
  wolf: {
    icon: 'wolf-head',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/wolf-head.html',
  },
  amphora: {
    icon: 'amphora',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/amphora.html',
  },
  anvil: { icon: 'anvil', author: 'lorc', link: 'https://game-icons.net/1x1/lorc/anvil.html' },
  apple: {
    icon: 'shiny-apple',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/shiny-apple.html',
  },
  axe: {
    icon: 'battle-axe',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/battle-axe.html',
  },
  backpack: {
    icon: 'knapsack',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/knapsack.html',
  },
  belt: { icon: 'belt', author: 'lucasms', link: 'https://game-icons.net/1x1/lucasms/belt.html' },
  bones: {
    icon: 'crossed-bones',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/crossed-bones.html',
  },
  book: {
    icon: 'book-cover',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/book-cover.html',
  },
  boot: {
    icon: 'leather-boot',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/leather-boot.html',
  },
  bow: {
    icon: 'high-shot',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/high-shot.html',
  },
  bread: {
    icon: 'bread',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/bread.html',
  },
  chain: {
    icon: 'crossed-chains',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/crossed-chains.html',
  },
  chest: {
    icon: 'locked-chest',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/locked-chest.html',
  },
  cloak: {
    icon: 'cape',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/cape.html',
  },
  coins: {
    icon: 'two-coins',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/two-coins.html',
  },
  compass: {
    icon: 'compass',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/compass.html',
  },
  crown: { icon: 'crown', author: 'lorc', link: 'https://game-icons.net/1x1/lorc/crown.html' },
  cuirass: {
    icon: 'chest-armor',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/chest-armor.html',
  },
  drops: {
    icon: 'droplets',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/droplets.html',
  },
  feather: {
    icon: 'feather',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/feather.html',
  },
  gem: {
    icon: 'cut-diamond',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/cut-diamond.html',
  },
  gift: {
    icon: 'present',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/present.html',
  },
  gloves: {
    icon: 'gloves',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/gloves.html',
  },
  helm: {
    icon: 'visored-helm',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/visored-helm.html',
  },
  hourglass: {
    icon: 'hourglass',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/hourglass.html',
  },
  key: { icon: 'key', author: 'lorc', link: 'https://game-icons.net/1x1/lorc/key.html' },
  lantern: {
    icon: 'lantern-flame',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/lantern-flame.html',
  },
  'leather-armor': {
    icon: 'leather-armor',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/leather-armor.html',
  },
  map: {
    icon: 'treasure-map',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/treasure-map.html',
  },
  meat: { icon: 'meat', author: 'lorc', link: 'https://game-icons.net/1x1/lorc/meat.html' },
  medkit: {
    icon: 'first-aid-kit',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/first-aid-kit.html',
  },
  'open-book': {
    icon: 'open-book',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/open-book.html',
  },
  pendant: {
    icon: 'gem-pendant',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/gem-pendant.html',
  },
  pickaxe: {
    icon: 'war-pick',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/war-pick.html',
  },
  potion: {
    icon: 'round-bottom-flask',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/round-bottom-flask.html',
  },
  quill: { icon: 'quill', author: 'lorc', link: 'https://game-icons.net/1x1/lorc/quill.html' },
  quiver: {
    icon: 'quiver',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/quiver.html',
  },
  ribbon: { icon: 'ribbon', author: 'lorc', link: 'https://game-icons.net/1x1/lorc/ribbon.html' },
  ring: {
    icon: 'big-diamond-ring',
    author: 'skoll',
    link: 'https://game-icons.net/1x1/skoll/big-diamond-ring.html',
  },
  sack: { icon: 'swap-bag', author: 'lorc', link: 'https://game-icons.net/1x1/lorc/swap-bag.html' },
  scroll: {
    icon: 'scroll-unfurled',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/scroll-unfurled.html',
  },
  shell: {
    icon: 'spiral-shell',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/spiral-shell.html',
  },
  shield: {
    icon: 'cross-shield',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/cross-shield.html',
  },
  skull: {
    icon: 'death-skull',
    author: 'sbed',
    link: 'https://game-icons.net/1x1/sbed/death-skull.html',
  },
  sparkles: {
    icon: 'sparkles',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/sparkles.html',
  },
  spectacles: {
    icon: 'spectacles',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/spectacles.html',
  },
  sword: {
    icon: 'broadsword',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/broadsword.html',
  },
  target: {
    icon: 'archery-target',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/archery-target.html',
  },
  tent: {
    icon: 'camping-tent',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/camping-tent.html',
  },
  toolbox: {
    icon: 'toolbox',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/toolbox.html',
  },
  wand: {
    icon: 'fairy-wand',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/fairy-wand.html',
  },
  warhammer: {
    icon: 'warhammer',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/warhammer.html',
  },
  armor: { icon: 'shield', author: 'sbed', link: 'https://game-icons.net/1x1/sbed/shield.html' },
  boots: {
    icon: 'boot-prints',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/boot-prints.html',
  },
  heart: { icon: 'hearts', author: 'skoll', link: 'https://game-icons.net/1x1/skoll/hearts.html' },
  'half-heart': {
    icon: 'half-heart',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/half-heart.html',
  },
  'broken-heart': {
    icon: 'broken-heart',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/broken-heart.html',
  },
  dash: { icon: 'sprint', author: 'lorc', link: 'https://game-icons.net/1x1/lorc/sprint.html' },
  bookshelf: {
    icon: 'bookshelf',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/bookshelf.html',
  },
  'crossed-swords': {
    icon: 'crossed-swords',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/crossed-swords.html',
  },
  dice: {
    icon: 'dice-twenty-faces-twenty',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/dice-twenty-faces-twenty.html',
  },
  house: {
    icon: 'house',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/house.html',
  },
  party: { icon: 'backup', author: 'lorc', link: 'https://game-icons.net/1x1/lorc/backup.html' },
  puzzle: {
    icon: 'jigsaw-piece',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/jigsaw-piece.html',
  },
  shop: {
    icon: 'shop',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/shop.html',
  },
  comet: {
    icon: 'comet-spark',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/comet-spark.html',
  },
  'domino-mask': {
    icon: 'domino-mask',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/domino-mask.html',
  },
  'druid-leaf': {
    icon: 'oak-leaf',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/oak-leaf.html',
  },
  fist: { icon: 'fist', author: 'skoll', link: 'https://game-icons.net/1x1/skoll/fist.html' },
  lyre: { icon: 'lyre', author: 'lorc', link: 'https://game-icons.net/1x1/lorc/lyre.html' },
  'patron-eye': {
    icon: 'warlock-eye',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/warlock-eye.html',
  },
  prayer: { icon: 'prayer', author: 'lorc', link: 'https://game-icons.net/1x1/lorc/prayer.html' },
  'templar-shield': {
    icon: 'templar-shield',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/templar-shield.html',
  },
  'battered-face': {
    icon: 'pummeled',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/pummeled.html',
  },
  'burst-cone': {
    icon: 'splash',
    author: 'sbed',
    link: 'https://game-icons.net/1x1/sbed/splash.html',
  },
  campfire: {
    icon: 'campfire',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/campfire.html',
  },
  castle: {
    icon: 'castle',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/castle.html',
  },
  cave: {
    icon: 'cave-entrance',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/cave-entrance.html',
  },
  door: {
    icon: 'wooden-door',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/wooden-door.html',
  },
  goblet: {
    icon: 'jeweled-chalice',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/jeweled-chalice.html',
  },
  gong: {
    icon: 'gong',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/gong.html',
  },
  laurels: {
    icon: 'laurels',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/laurels.html',
  },
  bed: {
    icon: 'bed',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/bed.html',
  },
  mug: {
    icon: 'beer-stein',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/beer-stein.html',
  },
  pine: {
    icon: 'pine-tree',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/pine-tree.html',
  },
  rockfall: {
    icon: 'falling-rocks',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/falling-rocks.html',
  },
  rain: { icon: 'raining', author: 'lorc', link: 'https://game-icons.net/1x1/lorc/raining.html' },
  scales: { icon: 'scales', author: 'lorc', link: 'https://game-icons.net/1x1/lorc/scales.html' },
  'shield-and-swords': {
    icon: 'swords-emblem',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/swords-emblem.html',
  },
  'sword-arm': {
    icon: 'sword-brandish',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/sword-brandish.html',
  },
  storm: {
    icon: 'lightning-storm',
    author: 'lorc',
    link: 'https://game-icons.net/1x1/lorc/lightning-storm.html',
  },
  talk: {
    icon: 'discussion',
    author: 'delapouite',
    link: 'https://game-icons.net/1x1/delapouite/discussion.html',
  },
  wave: { icon: 'big-wave', author: 'lorc', link: 'https://game-icons.net/1x1/lorc/big-wave.html' },
}
