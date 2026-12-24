import type { CSSProperties, ReactNode } from 'react'
import '@fontsource-variable/literata/wght.css'
import '@fontsource/marck-script/latin.css'
import '@fontsource/marck-script/latin-ext.css'
import { artUrl } from '@/shared/ui/art-url'
import { lengthOf, paragraphs } from '../domain/content'
import type { ShowContent } from '../domain/shows'
import { lineWidth, useFaces, widestWord, type Face } from './letter-width'
import { Seal } from './seal'
import './paper-edges.css'
import './paper.css'

export type PaperProps = {
  content: ShowContent
  /** The picture of a poster or a story card. */
  src?: string | null
  /** What the picture shows, for whoever does not see it. */
  alt?: string
  /** Its width over its height, to keep its place until it comes. */
  ratio?: number
  /** The picture is on its way: its place is kept. */
  waiting?: boolean
  onPictureError?: () => void
  size: 'full' | 'thumb' | 'table'
  /** Letters 1.4 times larger, reflowed. */
  large?: boolean
}

const Text = ({ body, fit }: { body: string; fit: CSSProperties }) => (
  <div className="paper-text" style={fit}>
    {paragraphs(body).map((paragraph, at) => (
      <p key={at}>{paragraph}</p>
    ))}
  </div>
)

/** The texts of a paper with the face each is drawn in. */
function lettering(content: Exclude<ShowContent, { kind: 'picture' }>): [Face, string][] {
  switch (content.kind) {
    case 'letter':
      return [
        ['strong', content.greeting],
        ['text', content.body],
        ['hand', content.signature],
      ]
    case 'note':
      return [['text', content.body]]
    case 'poster':
      return [
        ['poster', content.title + content.reward],
        ['text', content.who + content.body + content.reward_for + content.signature],
      ]
    case 'card':
      return [
        ['strong', content.title],
        ['text', content.body],
      ]
  }
}

/** A note of three words is written large; a long one has to fit. */
const noteSize = (body: string) =>
  lengthOf(body) <= 160 ? 'short' : lengthOf(body) <= 480 ? 'medium' : 'long'

/**
 * RYT-266 (M4): a letter, a note, a poster or a story card. Always real text; only the signature looks
 * handwritten. A paper is the same in both themes, and everything in it is measured in its own letters,
 * so the small one in "Mostrado" is the very one that was read.
 */
export function Paper({
  content,
  src,
  alt = '',
  ratio,
  waiting = false,
  onPictureError,
  size,
  large = false,
}: PaperProps): ReactNode {
  const texts = content.kind === 'picture' ? [] : lettering(content)
  const { loaded, drawn: ready } = useFaces(texts)
  if (content.kind === 'picture') return null
  const { kind } = content
  /**
   * Whatever the size asked for, the widest word fits its line; `lines`, for what is written large,
   * keeps the whole in that many. The room and the sizes are in the stylesheet (`--word`, `--line`).
   */
  const fit = (text: string, face: Face, lines?: number) =>
    ({
      '--word': widestWord(text, face, loaded).toFixed(3),
      // Only a word this long can meet the smallest size: then with a hyphen, never one letter alone.
      ...(/\S{18}/.test(text) && { hyphens: 'auto' }),
      ...(lines && { '--line': (lineWidth(text, face, loaded) / lines).toFixed(3) }),
    }) as CSSProperties
  const stock = {
    '--paper-stock': `url("${artUrl(`papers/${kind}`)}")`,
    ...(ratio && { '--ratio': ratio }),
  } as CSSProperties
  const Heading = size === 'thumb' ? 'p' : 'h2'
  const picture = src ? (
    <img
      className="paper-picture"
      src={src}
      alt={size === 'thumb' ? '' : alt}
      draggable={false}
      onError={onPictureError}
    />
  ) : waiting ? (
    <div className="paper-picture" />
  ) : null
  const sheet = (inside: ReactNode) => <div className="paper-sheet">{inside}</div>

  const drawn =
    content.kind === 'letter' ? (
      sheet(
        <>
          {content.greeting.trim() && (
            <p className="paper-greeting" style={fit(content.greeting, 'strong')}>
              {content.greeting}
            </p>
          )}
          <Text body={content.body} fit={fit(content.body, 'text')} />
          <div className="paper-end" data-signed={content.signature.trim() !== '' || undefined}>
            <Seal />
            {content.signature.trim() && (
              <p className="paper-signature" style={fit(content.signature, 'hand')}>
                {content.signature}
              </p>
            )}
          </div>
        </>,
      )
    ) : content.kind === 'note' ? (
      <>
        <div className="paper-fibre" />
        {sheet(<Text body={content.body} fit={fit(content.body, 'text')} />)}
      </>
    ) : content.kind === 'poster' ? (
      <>
        {sheet(
          <>
            <Heading className="paper-title" style={fit(content.title, 'poster', 2.5)}>
              {content.title}
            </Heading>
            {content.who.trim() && (
              <p className="paper-who" style={fit(content.who, 'text', 2.5)}>
                {content.who}
              </p>
            )}
            {picture && <div className="paper-frame">{picture}</div>}
            <Text body={content.body} fit={fit(content.body, 'text')} />
            {content.reward.trim() && (
              <p className="paper-reward" style={fit(content.reward, 'poster', 2.5)}>
                {content.reward}
              </p>
            )}
            {content.reward_for.trim() && (
              <p className="paper-for" style={fit(content.reward_for, 'text')}>
                {content.reward_for}
              </p>
            )}
            {content.signature.trim() && (
              <p className="paper-by" style={fit(content.signature, 'text')}>
                {content.signature}
              </p>
            )}
          </>,
        )}
        <span className="paper-nail" />
        <span className="paper-nail" />
      </>
    ) : (
      sheet(
        <>
          {picture}
          <div className="paper-words">
            <Heading className="paper-title" style={fit(content.title, 'strong')}>
              {content.title}
            </Heading>
            <Text body={content.body} fit={fit(content.body, 'text')} />
          </div>
        </>,
      )
    )

  const written = content.kind === 'note' ? noteSize(content.body) : undefined
  const paper = (
    <article
      className="paper user-copy"
      data-kind={kind}
      data-size={size}
      data-large={large || undefined}
      data-written={written}
      data-pictured={picture ? true : undefined}
      data-waiting={!ready || undefined}
      style={stock}
    >
      {drawn}
    </article>
  )
  return size === 'thumb' ? (
    <div className="paper-thumb" aria-hidden="true">
      {paper}
    </div>
  ) : (
    paper
  )
}
