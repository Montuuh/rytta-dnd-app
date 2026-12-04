import { Fragment, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { Picture } from '../domain/album'
import type {
  BookBlock,
  BookDoc,
  BookInline,
  BookListItem,
  BookPictureBlock,
  DiffBlock,
} from '../domain/book'
import type { Person } from '../domain/chronicle'
import { PictureImage } from './picture-thumb'

export type BookContext = {
  people: ReadonlyMap<string, Person>
  pictures: ReadonlyMap<string, Picture>
  /** Opens the person card (L11 A). */
  onMention: (personId: string) => void
}

/** A chapter body as React elements, one component per allowed node: text is never HTML. */
export function BookBody({ doc, context }: { doc: BookDoc; context: BookContext }) {
  const blocks = doc.content ?? []
  const first = blocks.findIndex((block) => block.type === 'paragraph' && hasText(block.content))
  return (
    <div className="chr-book-text">
      {blocks.map((block, index) => (
        <Block
          key={blockKey(block, index)}
          block={block}
          context={context}
          lead={index === first}
        />
      ))}
    </div>
  )
}

const hasText = (content: readonly BookInline[] | null | undefined) =>
  content?.[0]?.type === 'text' && /^\p{L}/u.test(content[0].text)

const blockKey = (block: BookBlock | BookListItem, index: number) =>
  ('attrs' in block && block.attrs && 'id' in block.attrs && block.attrs.id) || `b${index}`

function Block({
  block,
  context,
  lead = false,
}: {
  block: BookBlock
  context: BookContext
  lead?: boolean
}) {
  const { t } = useTranslation()
  switch (block.type) {
    case 'paragraph':
      return (
        <p className={lead ? 'chr-book-lead' : undefined}>
          <Inline content={block.content} context={context} />
        </p>
      )
    case 'heading':
      return block.attrs.level === 2 ? (
        <h3>
          <Inline content={block.content} context={context} />
        </h3>
      ) : (
        <h4>
          <Inline content={block.content} context={context} />
        </h4>
      )
    case 'blockquote':
      return (
        <blockquote>
          {block.content.map((p, i) => (
            <p key={p.attrs?.id ?? i}>
              <Inline content={p.content} context={context} />
            </p>
          ))}
        </blockquote>
      )
    case 'bulletList':
      return (
        <ul>
          {block.content.map((item, i) => (
            <Item key={i} item={item} context={context} />
          ))}
        </ul>
      )
    case 'orderedList':
      return (
        <ol start={block.attrs?.start ?? undefined}>
          {block.content.map((item, i) => (
            <Item key={i} item={item} context={context} />
          ))}
        </ol>
      )
    case 'asterism':
      return (
        <div className="chr-book-asterism" role="separator" aria-label={t('book.separator')}>
          <span aria-hidden="true">⁂</span>
        </div>
      )
    case 'picture':
      return <Figure block={block} context={context} />
  }
}

function Item({ item, context }: { item: BookListItem; context: BookContext }) {
  return (
    <li>
      {item.content.map((child, i) =>
        child.type === 'paragraph' ? (
          <p key={i}>
            <Inline content={child.content} context={context} />
          </p>
        ) : (
          <Block key={i} block={child} context={context} />
        ),
      )}
    </li>
  )
}

function Inline({
  content,
  context,
}: {
  content: readonly BookInline[] | null | undefined
  context: BookContext
}) {
  return (
    <>
      {(content ?? []).map((node, i) => {
        if (node.type === 'hardBreak') return <br key={i} />
        if (node.type === 'mention') return <Mention key={i} id={node.attrs.id} context={context} />
        let out: ReactNode = node.text
        for (const mark of node.marks ?? [])
          out = mark.type === 'bold' ? <strong>{out}</strong> : <em>{out}</em>
        return <Fragment key={i}>{out}</Fragment>
      })}
    </>
  )
}

function Mention({ id, context }: { id: string; context: BookContext }) {
  const { t } = useTranslation()
  const person = context.people.get(id)
  if (!person) return <span className="chr-book-unknown">{t('book.mentionUnknown')}</span>
  return (
    <button type="button" className="chr-book-mention" onClick={() => context.onMention(id)}>
      {person.name}
    </button>
  )
}

/** A picture block: the album pictures it names, its caption, and who appears in them. */
export function Figure({
  block,
  context,
  children,
  bare = false,
}: {
  block: BookPictureBlock
  context: Pick<BookContext, 'people' | 'pictures'>
  children?: ReactNode
  /** While writing, the caption is a field among `children`. */
  bare?: boolean
}) {
  const { t } = useTranslation()
  const { layout, pictures: ids, caption, side } = block.attrs
  const shown = ids.map((id) => context.pictures.get(id))
  const people = [...new Set(shown.flatMap((picture) => picture?.people ?? []))].flatMap(
    (id) => context.people.get(id)?.name ?? [],
  )
  const text = bare ? '' : caption?.trim() || shown.find((p) => p?.caption)?.caption || ''
  return (
    <figure className={`chr-book-figure is-${layout}${side === 'start' ? ' is-start' : ''}`}>
      <div className={layout === 'gallery' ? 'chr-book-gallery' : undefined}>
        {shown.map((picture, i) =>
          picture ? (
            <PictureImage
              key={picture.id}
              path={layout === 'gallery' ? picture.thumb_path : picture.full_path}
              alt={picture.alt}
              className="chr-book-img"
              style={{ aspectRatio: `${picture.width} / ${picture.height}` }}
            />
          ) : (
            <span key={ids[i]} className="chr-book-img chr-book-gone">
              {t('book.pictureMissing')}
            </span>
          ),
        )}
      </div>
      {(text || people.length > 0) && (
        <figcaption>
          {text && <span className="user-copy">{text}</span>}
          {people.length > 0 && <span className="chr-book-people">{people.join(', ')}</span>}
        </figcaption>
      )}
      {children}
    </figure>
  )
}

/** The page compared with an older version: what is new is marked inserted, what went deleted. */
export function BookCompare({ blocks }: { blocks: DiffBlock[] }) {
  return (
    <div className="chr-book-text chr-book-compare">
      {blocks.map((block, i) => {
        const parts = block.parts.map((part, j) =>
          part.kind === 'ins' ? (
            <ins key={j}>{part.text}</ins>
          ) : part.kind === 'del' ? (
            <del key={j}>{part.text}</del>
          ) : (
            <Fragment key={j}>{part.text}</Fragment>
          ),
        )
        const key = `${block.key}-${i}`
        switch (block.kind) {
          case 'heading':
            return <h3 key={key}>{parts}</h3>
          case 'quote':
            return <blockquote key={key}>{parts}</blockquote>
          case 'item':
            return (
              <p key={key} className="chr-book-item">
                {parts}
              </p>
            )
          case 'asterism':
            return (
              <div key={key} className="chr-book-asterism" aria-hidden="true">
                {parts}
              </div>
            )
          case 'picture':
            return (
              <p key={key} className="chr-book-figure-line">
                {parts}
              </p>
            )
          default:
            return <p key={key}>{parts}</p>
        }
      })}
    </div>
  )
}
