import { Button, Loader, Stack, Text } from '@mantine/core'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Blocks } from './entry-article'
import { useGlossary } from './glossary-context'

/**
 * RYT-188: the rules text of one entry, inline in another panel (the tarot hand reads its cards
 * here). Loads the bodies on first use and offers a retry when they fail.
 */
export function GlossaryEntryText({ id }: { id: string }) {
  const { t } = useTranslation()
  const glossary = useGlossary()
  const bodies = glossary?.bodies
  useEffect(() => {
    if (glossary && !bodies && !glossary.bodiesError) glossary.requestBodies()
  }, [glossary, bodies])
  if (!glossary) return null
  const body = bodies?.[id]
  if (body)
    return (
      <div className="gl-entry-text">
        <Blocks blocks={body.blocks} selfId={id} />
      </div>
    )
  if (glossary.bodiesError || glossary.indexError)
    return (
      <Stack gap="xs" align="flex-start" aria-live="polite">
        <Text size="sm">{t('glossary.loadError')}</Text>
        <Button variant="light" onClick={glossary.retry}>
          {t('common.retry')}
        </Button>
      </Stack>
    )
  if (bodies) return <Text size="sm">{t('glossary.notFound')}</Text>
  return <Loader size="sm" aria-label={t('glossary.loading')} />
}
