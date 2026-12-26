// RYT-242 (ADR 067, "Pictures"): pictures through the MCP server. Every member's AI reads the
// portraits the member may see; a Player's AI sets their own character's portrait at once; a DM's
// AI reads and sets creature and item pictures, at once when only the DM sees them and as a change
// waiting for the DM's approval when Players already do. Uploads and attaches run with the
// member's own session, through the media Worker and the RPCs the app uses.
import * as z from 'zod'
import type { ToolContext, ToolDefinition } from './catalog.ts'
import { ToolError } from './core.ts'
import { queue } from './pending.ts'
import { fileParam, pictureResult, picturePath, preparePicture, type Media } from './pictures.ts'
import { ownCharacter } from './reads.ts'

const campaignId = z.string().uuid().describe('A campaign id from my_campaigns.')
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown) => (typeof value === 'string' ? value : '')
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0)
const campaign = (args: Record<string, unknown>) => String(args.campaign_id)
const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

/** Public pictures (pack pictures and paintings) live on Rytta's public media host. */
export const publicMedia = 'https://media.rytta.app'
const srdId = /^[a-z0-9]+(-[a-z0-9]+)*$/

function media(context: ToolContext): Media {
  if (!context.media) throw new ToolError('Pictures are not available in this environment.')
  return context.media
}

/** Stores a ChatGPT image, prepared for Rytta, at a new path in the entity's folder. */
async function store(
  context: ToolContext,
  file: unknown,
  bucket: string,
  campaignId: string,
  folder: string,
  shape: 'square' | 'whole',
) {
  const files = media(context)
  const parsed = fileParam.safeParse(file)
  if (!parsed.success) throw new ToolError('Pass the image as a ChatGPT file.')
  const prepared = await preparePicture(await files.download(parsed.data), shape)
  const path = picturePath(files, campaignId, folder)
  await files.upload(bucket, path, prepared.bytes)
  return path
}

const picture = (bucket: string, path: string | null) => ({ bucket, path })

/** Refusals of the attach RPCs and the queue: the database changed nothing. */
const refused =
  /Stale revision|Forbidden|Invalid|Request mismatch|Too many pending|Image unavailable|unavailable|Unavailable/

/**
 * Runs what follows an upload; when the database refuses it (a stale revision, too many pending
 * changes), the stored file nothing uses goes again, so a refused call never costs storage.
 */
async function afterUpload<T>(
  context: ToolContext,
  bucket: string,
  path: string,
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await run()
  } catch (error) {
    // Only when the database refused: after a lost connection the change may have been saved.
    const message = error instanceof Error ? error.message : ''
    if (refused.test(message))
      await media(context)
        .forget(bucket, path)
        .catch(() => {})
    throw error
  }
}

async function signed(context: ToolContext, bucket: string, path: string | null) {
  if (!path) return null
  return media(context).sign(bucket, path)
}

/** A character of the campaign the member may name, from the party overview. */
async function characterOf(context: ToolContext, campaignId: string, wanted: string) {
  const rows = (await context.db.rpc('get_party_overview', { target_campaign: campaignId })) as
    unknown[] | null
  const party = (Array.isArray(rows) ? rows : []).filter(isRecord)
  const key = fold(wanted)
  const found =
    party.find((row) => text(row.id) === wanted.toLowerCase()) ??
    party.find((row) => fold(text(row.name)) === key) ??
    party.find((row) => key && fold(text(row.name)).includes(key))
  if (!found)
    throw new ToolError(
      `No character called "${wanted.slice(0, 60)}" in this campaign that the member can see.`,
    )
  return { id: text(found.id), name: text(found.name) }
}

async function characterPicture(context: ToolContext, args: Record<string, unknown>) {
  const c = campaign(args)
  const character = await characterOf(context, c, text(args.character))
  const portraits = (await context.db.rpc('list_character_portraits', {
    target_campaign: c,
  })) as unknown[] | null
  const own = (Array.isArray(portraits) ? portraits : [])
    .filter(isRecord)
    .find((row) => text(row.character_id) === character.id)
  const path = own ? text(own.portrait_path) || null : null
  const link = await signed(context, 'character-portraits', path)
  return pictureResult(
    media(context),
    { character: character.name, character_id: character.id },
    link,
  )
}

async function setPortrait(context: ToolContext, args: Record<string, unknown>) {
  const c = campaign(args)
  const character = await ownCharacter(context.db, c, args.character_id)
  const path = await store(context, args.image, 'character-portraits', c, character.id, 'square')
  await afterUpload(context, 'character-portraits', path, () =>
    context.db.rpc('set_character_portrait', {
      target_campaign: c,
      target_character: character.id,
      new_path: path,
    }),
  )
  const link = await signed(context, 'character-portraits', path)
  return pictureResult(
    media(context),
    { character: character.name, portrait: 'changed', ...picture('character-portraits', path) },
    link,
  )
}

type Target = {
  kind: 'item' | 'template' | 'srd'
  id: string
  name?: string
  path: string | null
  revision?: number
  visible: boolean
  basic_key?: string | null
}

async function target(context: ToolContext, kind: Target['kind'], c: string, id: string) {
  try {
    return (await context.db.rpc('mcp_picture_target', {
      target_kind: kind,
      target_campaign: c,
      target_id: id,
    })) as Target
  } catch {
    throw new ToolError(
      kind === 'item'
        ? 'No such item in this campaign: use an item id from search_items.'
        : 'No such creature in this campaign: use a ref from search_creatures.',
    )
  }
}

/** A creature ref from search_creatures: a homebrew template, an SRD creature or another pack's. */
function creatureRef(ref: string) {
  if (ref.startsWith('template:')) return { kind: 'template' as const, id: ref.slice(9) }
  if (srdId.test(ref) && ref.length <= 80) return { kind: 'srd' as const, id: ref }
  return { kind: 'pack' as const, id: ref }
}

/** A pack's own picture of a creature or an item, public on Rytta's media host. */
async function packPicture(context: ToolContext, c: string, kind: 'creature' | 'item', id: string) {
  const rows = (await context.db.rpc('get_campaign_pack_images', { target_campaign: c })) as
    unknown[] | null
  const row = (Array.isArray(rows) ? rows : [])
    .filter(isRecord)
    .find((entry) => entry.kind === kind && entry.id === id)
  const path = row ? text(row.path) : ''
  return /^(public|pre)\/[0-9a-z-]+(\/[0-9a-z.-]+){1,3}$/.test(path)
    ? `${publicMedia}/${path}`
    : null
}

async function creaturePicture(context: ToolContext, args: Record<string, unknown>) {
  const c = campaign(args)
  const ref = creatureRef(text(args.ref))
  if (ref.kind === 'template') {
    const t = await target(context, 'template', c, ref.id)
    return pictureResult(
      media(context),
      { creature: t.name, ref: text(args.ref), source: t.path ? 'campaign' : null },
      await signed(context, 'creature-images', t.path),
    )
  }
  if (ref.kind === 'srd') {
    const t = await target(context, 'srd', c, ref.id)
    if (t.path)
      return pictureResult(
        media(context),
        { ref: ref.id, source: 'campaign' },
        await signed(context, 'creature-images', t.path),
      )
  }
  const pack = await packPicture(context, c, 'creature', ref.id)
  if (pack) return pictureResult(media(context), { ref: ref.id, source: 'pack' }, pack)
  if (ref.kind === 'srd') {
    const painting = `${publicMedia}/paintings/bestiary/art/${ref.id}.webp`
    const bytes = await media(context)
      .read(painting)
      .catch(() => null)
    if (bytes) return pictureResult(media(context), { ref: ref.id, source: 'painting' }, painting)
  }
  return pictureResult(media(context), { ref: ref.id, source: null }, null)
}

async function setCreaturePicture(context: ToolContext, args: Record<string, unknown>) {
  const c = campaign(args)
  const ref = creatureRef(text(args.ref))
  if (ref.kind === 'pack')
    throw new ToolError(
      'Only homebrew creatures (template: refs) and SRD creatures can get a picture of their own here.',
    )
  if (ref.kind === 'srd') {
    await target(context, 'srd', c, ref.id)
    const path = await store(context, args.image, 'creature-images', c, `srd-${ref.id}`, 'square')
    await afterUpload(context, 'creature-images', path, () =>
      context.db.rpc('set_creature_srd_image', {
        target_campaign: c,
        target_srd: ref.id,
        new_path: path,
        request_id: context.action,
      }),
    )
    return pictureResult(
      media(context),
      { ref: ref.id, picture_set: true },
      await signed(context, 'creature-images', path),
    )
  }
  const before = await target(context, 'template', c, ref.id)
  const path = await store(context, args.image, 'creature-images', c, before.id, 'square')
  const queued = await afterUpload(context, 'creature-images', path, async () => {
    // Read again after the upload: a fight that began meanwhile makes the change wait.
    const t = await target(context, 'template', c, ref.id)
    if (t.visible)
      return queue(
        context,
        'creature_picture',
        {
          title: `New picture for ${text(t.name)}`,
          lines: [{ label: 'Creature', after: text(t.name) }],
          visible_to_players: true,
        },
        { template: t.id, expected_revision: num(t.revision), path },
      )
    await context.db.rpc('set_combatant_template_image', {
      target_campaign: c,
      target_template: t.id,
      expected_revision: num(t.revision),
      new_path: path,
      request_id: context.action,
    })
    return null
  })
  if (queued) return queued
  const t = before
  return pictureResult(
    media(context),
    { creature: t.name, picture_set: true },
    await signed(context, 'creature-images', path),
  )
}

async function itemPicture(context: ToolContext, args: Record<string, unknown>) {
  const c = campaign(args)
  const t = await target(context, 'item', c, text(args.item_id))
  if (t.path)
    return pictureResult(
      media(context),
      { item: t.name, source: 'campaign' },
      await signed(context, 'item-images', t.path),
    )
  const pack = t.basic_key ? await packPicture(context, c, 'item', t.basic_key) : null
  return pictureResult(media(context), { item: t.name, source: pack ? 'pack' : null }, pack)
}

async function setItemPicture(context: ToolContext, args: Record<string, unknown>) {
  const c = campaign(args)
  const before = await target(context, 'item', c, text(args.item_id))
  const path = await store(context, args.image, 'item-images', c, before.id, 'whole')
  const queued = await afterUpload(context, 'item-images', path, async () => {
    // Read again after the upload: an item a Player took meanwhile makes the change wait.
    const t = await target(context, 'item', c, before.id)
    if (t.visible)
      return queue(
        context,
        'item_picture',
        {
          title: `New picture for ${text(t.name)}`,
          lines: [{ label: 'Item', after: text(t.name) }],
          visible_to_players: true,
        },
        { definition: t.id, expected_revision: num(t.revision), path },
      )
    await context.db.rpc('set_item_image', {
      target_campaign: c,
      target_definition: t.id,
      expected_revision: num(t.revision),
      new_path: path,
      request_id: context.action,
    })
    return null
  })
  if (queued) return queued
  const t = before
  return pictureResult(
    media(context),
    { item: t.name, picture_set: true },
    await signed(context, 'item-images', path),
  )
}

const image = fileParam

export const pictureTools: ToolDefinition[] = [
  {
    name: 'character_picture',
    title: "A character's portrait",
    toolset: 'core',
    write: false,
    description:
      "The portrait of a character of the campaign the member may see (a DM: every character; a Player: their own and their teammates' current portraits), as an image and a link valid for an hour. Name the character or pass its id.",
    input: z.object({
      campaign_id: campaignId,
      character: z.string().min(1).max(80).describe('Name or id of the character.'),
    }),
    run: characterPicture,
  },
  {
    name: 'set_my_portrait',
    title: 'Set my portrait',
    toolset: 'player',
    write: true,
    description:
      "Makes an image from ChatGPT the portrait of the member's own character, at once, as in Rytta. The image is cropped square from its centre. Pass the image file itself.",
    input: z.object({
      campaign_id: campaignId,
      character_id: z
        .string()
        .uuid()
        .optional()
        .describe("The member's character; empty for their character in play."),
      image,
    }),
    fileParams: ['image'],
    target: (args) => `portrait:${String(args.character_id ?? 'in-play')}`,
    run: setPortrait,
  },
  {
    name: 'creature_picture',
    title: "A creature's picture",
    toolset: 'bestiary',
    write: false,
    description:
      "A creature's picture as the DM sees it in Rytta: the campaign's own picture, otherwise the pack's picture or the SRD painting, as an image and a link. Use a ref from search_creatures.",
    input: z.object({
      campaign_id: campaignId,
      ref: z.string().min(1).max(200).describe('A creature ref from search_creatures.'),
    }),
    run: creaturePicture,
  },
  {
    name: 'set_creature_picture',
    title: 'Set a creature picture',
    toolset: 'bestiary',
    write: true,
    description:
      "Makes an image from ChatGPT the picture of a homebrew creature (template: ref) or of an SRD creature in this campaign, cropped square. At once while only the DM sees the creature; when it has fought visibly the change waits for the DM's approval in Rytta. Pass the image file itself.",
    input: z.object({
      campaign_id: campaignId,
      ref: z.string().min(1).max(200).describe('A creature ref from search_creatures.'),
      image,
    }),
    fileParams: ['image'],
    target: (args) => `creature:${String(args.ref).slice(0, 120)}`,
    run: setCreaturePicture,
  },
  {
    name: 'item_picture',
    title: "An item's picture",
    toolset: 'items',
    write: false,
    description:
      "A campaign item's picture: its own, otherwise its pack's, as an image and a link. Use an item id from search_items.",
    input: z.object({
      campaign_id: campaignId,
      item_id: z.string().uuid().describe('An item id from search_items.'),
    }),
    run: itemPicture,
  },
  {
    name: 'set_item_picture',
    title: 'Set an item picture',
    toolset: 'items',
    write: true,
    description:
      "Makes an image from ChatGPT the picture of a campaign item. At once while only the DM sees the item; when Players already see it (carried, in the basic catalogue, made by a Player or for sale in a shop they see) the change waits for the DM's approval in Rytta. Pass the image file itself.",
    input: z.object({
      campaign_id: campaignId,
      item_id: z.string().uuid().describe('An item id from search_items.'),
      image,
    }),
    fileParams: ['image'],
    target: (args) => `item:${String(args.item_id)}`,
    run: setItemPicture,
  },
]
