import type { CSSProperties, ReactNode } from 'react'
import '@fontsource-variable/literata/wght.css'
import '@fontsource/marck-script/latin.css'
import '@fontsource/marck-script/latin-ext.css'
import { artUrl } from '@/shared/ui/art-url'
import { lengthOf, paragraphs } from '../domain/content'
import type { ShowContent } from '../domain/shows'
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

const Text = ({ body }: { body: string }) => (
  <div className="paper-text">
    {paragraphs(body).map((paragraph, at) => (
      <p key={at}>{paragraph}</p>
    ))}
  </div>
)

/**
 * Letters that fill the line as printed ones do: the longest word fits the sheet and the whole takes
 * three lines at most. `most` and `least` are in em of the paper; the room is measured by CSS.
 */
function fitted(text: string, most: number, least = 1.35): CSSProperties {
  const longest = Math.max(1, ...text.split(/\s+/).map(lengthOf))
  const share = Math.max(longest, lengthOf(text) / 2.4)
  return {
    '--fit': `${(165 / share).toFixed(1)}cqi`,
    '--most': `${most}em`,
    '--least': `${least}em`,
  } as CSSProperties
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
  if (content.kind === 'picture') return null
  const { kind } = content
  const stock = { '--paper-stock': `url("${artUrl(`papers/${kind}`)}")` } as CSSProperties
  const Heading = size === 'thumb' ? 'p' : 'h2'
  const shape = ratio ? ({ '--ratio': ratio } as CSSProperties) : undefined
  const picture = src ? (
    <img
      className="paper-picture"
      src={src}
      alt={size === 'thumb' ? '' : alt}
      draggable={false}
      style={shape}
      onError={onPictureError}
    />
  ) : waiting ? (
    <div className="paper-picture" style={shape} />
  ) : null
  const sheet = (inside: ReactNode) => <div className="paper-sheet">{inside}</div>

  const drawn =
    content.kind === 'letter' ? (
      sheet(
        <>
          {content.greeting.trim() && <p className="paper-greeting">{content.greeting}</p>}
          <Text body={content.body} />
          <div className="paper-end" data-signed={content.signature.trim() !== '' || undefined}>
            <Seal />
            {content.signature.trim() && <p className="paper-signature">{content.signature}</p>}
          </div>
        </>,
      )
    ) : content.kind === 'note' ? (
      <>
        <div className="paper-fibre" />
        {sheet(<Text body={content.body} />)}
      </>
    ) : content.kind === 'poster' ? (
      <>
        {sheet(
          <>
            <Heading className="paper-title" style={fitted(content.title, 3.5)}>
              {content.title}
            </Heading>
            {content.who.trim() && (
              <p className="paper-who" style={fitted(content.who, 1.42, 1)}>
                {content.who}
              </p>
            )}
            {picture && <div className="paper-frame">{picture}</div>}
            <Text body={content.body} />
            {content.reward.trim() && (
              <p className="paper-reward" style={fitted(content.reward, 2.8)}>
                {content.reward}
              </p>
            )}
            {content.reward_for.trim() && <p className="paper-for">{content.reward_for}</p>}
            {content.signature.trim() && <p className="paper-by">{content.signature}</p>}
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
            <Heading className="paper-title">{content.title}</Heading>
            <Text body={content.body} />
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
