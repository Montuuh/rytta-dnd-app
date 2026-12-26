import { contentLimits, labelMax, type PreparedFile, type ShowContent } from './shows'

/** As the database counts them. */
export const lengthOf = (value: string) => [...value].length
const tidy = (value: string) => value.replace(/\r\n?/g, '\n').trim()

/** The texts of a content with their limits, in the order they are written. */
const fieldsOf = ({ kind, ...texts }: ShowContent) =>
  Object.entries(contentLimits[kind]).map(([field, max]) => ({
    field,
    max,
    value: tidy((texts as Record<string, string>)[field] ?? ''),
  }))

/** The first text over its limit, to take the reader to it. */
export const tooLong = (content: ShowContent): string | null =>
  fieldsOf(content).find(({ value, max }) => lengthOf(value) > max)?.field ?? null

/** What cannot be shown without: a letter and a note their text, a poster and a card their title. */
export function missing(content: ShowContent): 'body' | 'title' | null {
  if (content.kind === 'picture') return null
  const field = content.kind === 'letter' || content.kind === 'note' ? 'body' : 'title'
  const value = field === 'body' ? content.body : 'title' in content ? content.title : ''
  return tidy(value) === '' ? field : null
}

/** A counter shows from nine tenths of the limit. */
export const nearLimit = (value: string, max: number) => lengthOf(value) >= max * 0.9

/** What `show_to_table` takes for something new. */
export const newShow = (content: ShowContent, label: string, file: PreparedFile | null) => ({
  kind: content.kind,
  content: Object.fromEntries(fieldsOf(content).map(({ field, value }) => [field, value])),
  label: [...tidy(label)].slice(0, labelMax).join(''),
  full_path: file?.full_path ?? null,
  thumb_path: file?.thumb_path ?? null,
  width: file?.width ?? null,
  height: file?.height ?? null,
})

/** Its description goes only with the title it came with: a DM who changes one does not see the other. */
export const titled = <C extends ShowContent>(content: C, title: string): C =>
  content.kind === 'picture' && title !== content.title ? { ...content, title, alt: '' } : content

/** An empty line starts a paragraph; one line break stays inside it. */
export const paragraphs = (body: string): string[] =>
  tidy(body)
    .split(/\n[^\S\n]*(?:\n[^\S\n]*)+/)
    .filter((paragraph) => paragraph !== '')
