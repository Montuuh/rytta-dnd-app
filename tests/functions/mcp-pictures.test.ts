import { Colors, Image } from 'imagescript'
import { describe, expect, it } from 'vitest'
import type { Db } from '../../supabase/functions/_shared/ai/tools.ts'
import type { ToolContext } from '../../supabase/functions/_shared/mcp/catalog.ts'
import { ToolError } from '../../supabase/functions/_shared/mcp/core.ts'
import { pictureTools } from '../../supabase/functions/_shared/mcp/picture-tools.ts'
import {
  MAX_STORED_BYTES,
  PictureResult,
  allowedLink,
  defaultFileHosts,
  downloadPicture,
  preparePicture,
  sniff,
  type Media,
} from '../../supabase/functions/_shared/mcp/pictures.ts'

// RYT-242 (ADR 067, "Pictures"): where the MCP server takes pictures from, how it prepares them and
// which picture changes run at once and which wait for the DM's approval.
const campaign = '0b6a3c1e-8f4d-4a8e-9a51-1c2d3e4f5a6b'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
type Call = { name: string; args: Record<string, unknown> }

async function png(width: number, height: number) {
  const image = new Image(width, height)
  image.fill((x, y) => Colors.fromRGBA(x % 256, y % 256, (x * y) % 256, 255))
  return image.encodePNG()
}

const file = (url = 'https://files.oaiusercontent.com/file-abc?sig=secret') => ({
  download_url: url,
  file_id: 'file-abc',
  mime_type: 'image/png',
  file_name: 'portrait.png',
})

describe('links Rytta downloads from', () => {
  it('accepts https on OpenAI user content hosts only', () => {
    for (const ok of [
      'https://files.oaiusercontent.com/file-1?x=1',
      'https://sdmntprwestus.oaiusercontent.com/files/a',
    ])
      expect(allowedLink(ok, defaultFileHosts), ok).not.toBeNull()
    for (const bad of [
      'http://files.oaiusercontent.com/file-1',
      'https://evil-oaiusercontent.com/x',
      'https://oaiusercontent.com.evil.example/x',
      'https://files.oaiusercontent.com:8443/x',
      'https://user:pass@files.oaiusercontent.com/x',
      'https://127.0.0.1/x',
      'https://[::1]/x',
      'https://169.254.169.254/latest/meta-data',
      'https://example.com/cat.png',
      'https://cdn.openai.com/x.png',
      'file:///etc/passwd',
      'not a link',
    ])
      expect(allowedLink(bad, defaultFileHosts), bad).toBeNull()
  })

  it('knows PNG, JPEG and WebP by their bytes and nothing else', async () => {
    expect(sniff(await png(4, 4))).toBe('png')
    expect(sniff(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe('jpeg')
    expect(sniff(new TextEncoder().encode('RIFF\u0000\u0000\u0000\u0000WEBPVP8 '))).toBe('webp')
    expect(sniff(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull()
    expect(sniff(new TextEncoder().encode('GIF89a......'))).toBeNull()
  })
})

describe('downloading a ChatGPT file', () => {
  const answer =
    (responses: Response[], seen: string[] = []) =>
    async (url: string) => {
      seen.push(url)
      return responses.shift() ?? new Response(null, { status: 500 })
    }

  it('downloads an image and follows redirects only onto allowed hosts', async () => {
    const bytes = await png(8, 8)
    const seen: string[] = []
    const got = await downloadPicture(
      file(),
      answer(
        [
          new Response(null, {
            status: 302,
            headers: { location: 'https://cdn.oaiusercontent.com/real' },
          }),
          new Response(bytes),
        ],
        seen,
      ),
    )
    expect(got).toEqual(new Uint8Array(bytes))
    expect(seen).toEqual([
      'https://files.oaiusercontent.com/file-abc?sig=secret',
      'https://cdn.oaiusercontent.com/real',
    ])
  })

  it('refuses other hosts before any request, and logs only the host', async () => {
    const seen: string[] = []
    const logged: string[] = []
    await expect(
      downloadPicture(
        file('https://attacker.example/x.png?token=abc'),
        answer([], seen),
        defaultFileHosts,
        (line) => logged.push(line),
      ),
    ).rejects.toThrow(ToolError)
    expect(seen).toEqual([])
    expect(logged.join(' ')).toContain('attacker.example')
    expect(logged.join(' ')).not.toContain('token')
  })

  it('refuses a redirect off the allowed hosts, a fourth redirect, errors, large and non-image files', async () => {
    const away = new Response(null, {
      status: 302,
      headers: { location: 'http://169.254.169.254/' },
    })
    await expect(downloadPicture(file(), answer([away]))).rejects.toThrow(ToolError)
    const hop = () =>
      new Response(null, { status: 302, headers: { location: 'https://a.oaiusercontent.com/' } })
    await expect(
      downloadPicture(file(), answer([hop(), hop(), hop(), hop(), new Response(await png(2, 2))])),
    ).rejects.toThrow(ToolError)
    await expect(
      downloadPicture(file(), answer([new Response('gone', { status: 404 })])),
    ).rejects.toThrow(/expired/)
    await expect(
      downloadPicture(
        file(),
        answer([new Response('x', { headers: { 'content-length': String(30 * 1024 * 1024) } })]),
      ),
    ).rejects.toThrow(/20 MB/)
    await expect(
      downloadPicture(file(), answer([new Response('<svg onload="alert(1)"/>')])),
    ).rejects.toThrow(/PNG, JPEG or WebP/)
  })
})

describe('preparing a picture as the app does', () => {
  it('crops portraits square from the centre and keeps items whole, WebP at most 1024 px', async () => {
    const source = await png(1600, 900)
    const square = await preparePicture(source, 'square')
    expect([square.width, square.height]).toEqual([900, 900])
    expect(sniff(square.bytes)).toBe('webp')
    expect(square.bytes.byteLength).toBeLessThanOrEqual(MAX_STORED_BYTES)
    const whole = await preparePicture(source, 'whole')
    expect([whole.width, whole.height]).toEqual([1024, 576])
    const big = await preparePicture(await png(2000, 2000), 'square')
    expect([big.width, big.height]).toEqual([1024, 1024])
  })

  it('refuses a picture whose header claims more than 16 megapixels, before decoding', async () => {
    const bomb = new Uint8Array(await png(1, 1))
    // IHDR width and height (bytes 16..23): 6000 x 6000.
    new DataView(bomb.buffer).setUint32(16, 6000)
    new DataView(bomb.buffer).setUint32(20, 6000)
    await expect(preparePicture(bomb, 'square')).rejects.toThrow(/too large/)
  })

  it('refuses bytes that only look like an image', async () => {
    const fake = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0])
    await expect(preparePicture(fake, 'square')).rejects.toThrow(ToolError)
  })
})

describe('picture tools (RYT-242)', () => {
  async function setup(rpcs: Record<string, unknown>, tables: Record<string, unknown[]> = {}) {
    const calls: Call[] = []
    const uploads: { bucket: string; path: string; size: number }[] = []
    const forgotten: string[] = []
    const db: Db = {
      user: id(99),
      async rpc(name, args) {
        calls.push({ name, args })
        if (name === 'mcp_queue') return { id: id(77), expires_at: 'tomorrow' }
        return rpcs[name] ?? null
      },
      async select(table, _columns, filters) {
        return ((tables[table] ?? []) as Record<string, unknown>[]).filter((row) =>
          Object.entries(filters).every(([k, v]) => row[k] === v),
        )
      },
    }
    const picture = await png(64, 48)
    const media: Media = {
      environment: 'public',
      download: async () => picture,
      upload: async (bucket, path, bytes) => {
        uploads.push({ bucket, path, size: bytes.byteLength })
      },
      forget: async (_bucket, path) => {
        forgotten.push(path)
      },
      sign: async (bucket, path) =>
        `https://files.rytta.app/storage/v1/object/sign/${bucket}/${path}?token=1.x`,
      read: async () => picture,
    }
    const context: ToolContext = { db, campaigns: [], action: id(1), media }
    const run = (name: string, args: Record<string, unknown>) => {
      const tool = pictureTools.find((t) => t.name === name)!
      return tool.run(context, tool.input.parse({ campaign_id: campaign, ...args }))
    }
    return { calls, uploads, forgotten, run }
  }
  const image = file()

  it('sets the member’s own portrait at once in their character’s folder', async () => {
    const t = await setup(
      {},
      {
        characters: [
          { id: id(5), name: 'Lilia', campaign_id: campaign, user_id: id(99), is_active: true },
        ],
      },
    )
    const result = (await t.run('set_my_portrait', { image })) as PictureResult
    expect(t.uploads).toEqual([
      {
        bucket: 'character-portraits',
        path: expect.stringMatching(
          new RegExp(`^public/${campaign}/${id(5)}/[0-9a-f-]{36}\\.webp$`),
        ),
        size: expect.any(Number),
      },
    ])
    expect(t.calls.map((c) => c.name)).toEqual(['set_character_portrait'])
    expect(t.calls[0]!.args).toEqual({
      target_campaign: campaign,
      target_character: id(5),
      new_path: t.uploads[0]!.path,
    })
    expect(result.image?.mimeType).toBe('image/jpeg')
  })

  it('never sets a teammate’s portrait', async () => {
    const t = await setup(
      {},
      {
        characters: [
          { id: id(6), name: 'Vakkrak', campaign_id: campaign, user_id: id(2), is_active: true },
        ],
      },
    )
    await expect(t.run('set_my_portrait', { character_id: id(6), image })).rejects.toThrow(
      ToolError,
    )
    expect(t.uploads).toEqual([])
  })

  it('reads a teammate’s portrait only through what the member may see', async () => {
    const t = await setup({
      get_party_overview: [{ id: id(6), name: 'Vakkrak', is_assigned: true }],
      list_character_portraits: [
        { character_id: id(6), portrait_path: `public/${campaign}/${id(6)}/p.webp` },
      ],
    })
    const result = (await t.run('character_picture', { character: 'vakkrak' })) as PictureResult
    expect(result.data).toMatchObject({
      character: 'Vakkrak',
      picture: { link_valid_for: '1 hour' },
    })
    expect(result.image).not.toBeNull()
    await expect(t.run('character_picture', { character: 'Bío' })).rejects.toThrow(ToolError)
  })

  it('sets a picture at once while only the DM sees the item, and queues it when Players do', async () => {
    const quiet = await setup({
      mcp_picture_target: {
        kind: 'item',
        id: id(8),
        name: 'Frost Dagger',
        path: null,
        revision: 4,
        visible: false,
      },
    })
    await quiet.run('set_item_picture', { item_id: id(8), image })
    // The target is read again after the upload, so a Player who took the item meanwhile counts.
    expect(quiet.calls.map((c) => c.name)).toEqual([
      'mcp_picture_target',
      'mcp_picture_target',
      'set_item_image',
    ])
    expect(quiet.calls[2]!.args).toMatchObject({
      target_definition: id(8),
      expected_revision: 4,
      new_path: quiet.uploads[0]!.path,
      request_id: id(1),
    })
    const seen = await setup({
      mcp_picture_target: {
        kind: 'item',
        id: id(8),
        name: 'Frost Dagger',
        path: null,
        revision: 4,
        visible: true,
      },
    })
    const queued = await seen.run('set_item_picture', { item_id: id(8), image })
    expect(seen.calls.map((c) => c.name)).toEqual([
      'mcp_picture_target',
      'mcp_picture_target',
      'mcp_queue',
    ])
    expect(seen.calls[2]!.args).toMatchObject({
      kind: 'item_picture',
      call: { definition: id(8), expected_revision: 4, path: seen.uploads[0]!.path },
    })
    expect(queued).toMatchObject({ status: 'waiting_for_approval' })
  })

  it('queues a creature that fought visibly, sets an SRD creature’s own picture, refuses other packs', async () => {
    const fought = await setup({
      mcp_picture_target: {
        kind: 'template',
        id: id(9),
        name: 'Tatre',
        path: null,
        revision: 2,
        visible: true,
      },
    })
    await fought.run('set_creature_picture', { ref: `template:${id(9)}`, image })
    expect(fought.calls.map((c) => c.name)).toEqual([
      'mcp_picture_target',
      'mcp_picture_target',
      'mcp_queue',
    ])
    const srd = await setup({
      mcp_picture_target: { kind: 'srd', id: 'goblin', path: null, visible: false },
    })
    await srd.run('set_creature_picture', { ref: 'goblin', image })
    expect(srd.uploads[0]!.path).toMatch(new RegExp(`^public/${campaign}/srd-goblin/`))
    expect(srd.calls.at(-1)).toMatchObject({
      name: 'set_creature_srd_image',
      args: { target_srd: 'goblin' },
    })
    const other = await setup({})
    await expect(
      other.run('set_creature_picture', { ref: 'strixhaven--daemogoth', image }),
    ).rejects.toThrow(/Only homebrew/)
    expect(other.uploads).toEqual([])
  })

  it('removes the stored file when the picture cannot be attached', async () => {
    const t = await setup({
      mcp_picture_target: {
        kind: 'item',
        id: id(8),
        name: 'Frost Dagger',
        path: null,
        revision: 4,
        visible: false,
      },
    })
    const tool = pictureTools.find((x) => x.name === 'set_item_picture')!
    const failing: ToolContext = {
      db: {
        user: id(99),
        rpc: async (name) => {
          if (name === 'set_item_image') throw new Error('Stale revision')
          return {
            kind: 'item',
            id: id(8),
            name: 'Frost Dagger',
            path: null,
            revision: 4,
            visible: false,
          }
        },
        select: async () => [],
      },
      campaigns: [],
      action: id(1),
      media: {
        environment: 'public',
        download: async () => png(32, 32),
        upload: async (bucket, path, bytes) => {
          t.uploads.push({ bucket, path, size: bytes.byteLength })
        },
        forget: async (_bucket, path) => {
          t.forgotten.push(path)
        },
        sign: async () => null,
        read: async () => null,
      },
    }
    await expect(
      tool.run(failing, { campaign_id: campaign, item_id: id(8), image }),
    ).rejects.toThrow(/Stale revision/)
    expect(t.forgotten).toEqual([t.uploads[0]!.path])
    // A lost connection may have saved the change: the file stays.
    failing.db.rpc = async (name) => {
      if (name === 'set_item_image') throw new Error('fetch failed')
      return {
        kind: 'item',
        id: id(8),
        name: 'Frost Dagger',
        path: null,
        revision: 4,
        visible: false,
      }
    }
    await expect(
      tool.run(failing, { campaign_id: campaign, item_id: id(8), image }),
    ).rejects.toThrow(/fetch failed/)
    expect(t.forgotten).toHaveLength(1)
  })

  it('declares its image inputs as ChatGPT file parameters', () => {
    const writes = pictureTools.filter((t) => t.write)
    expect(writes.map((t) => [t.name, t.fileParams])).toEqual([
      ['set_my_portrait', ['image']],
      ['set_creature_picture', ['image']],
      ['set_item_picture', ['image']],
    ])
    const schema = pictureTools[1]!.input.toJSONSchema() as unknown as {
      properties: { image: { required: string[]; properties: Record<string, unknown> } }
    }
    expect(schema.properties.image.required).toEqual(['download_url', 'file_id'])
    expect(Object.keys(schema.properties.image.properties).sort()).toEqual([
      'download_url',
      'file_id',
      'file_name',
      'mime_type',
    ])
  })

  it('says pictures are unavailable where the server has no media client', async () => {
    const tool = pictureTools.find((t) => t.name === 'set_item_picture')!
    const db = {
      user: id(99),
      rpc: async () => ({ id: id(8), visible: false, revision: 1 }),
      select: async () => [],
    } as Db
    await expect(
      tool.run(
        { db, campaigns: [], action: id(1) },
        { campaign_id: campaign, item_id: id(8), image },
      ),
    ).rejects.toThrow(/not available/)
  })
})
