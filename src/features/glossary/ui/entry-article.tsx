import { Accordion, Title } from '@mantine/core'
import type { Ref } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { entryOriginById } from '@/shared/api/pack-origins'
import { usePackOrigins } from '@/shared/ui/pack-origins-context'
import { LedgerFrame } from '@/shared/ui/ledger-frame'
import { PinSlot } from '@/shared/ui/pin-slot'
import type { GlossaryEntry } from '../domain/catalog'
import { homebrewParagraphs, type HomebrewEntry } from '../domain/homebrew'
import { factKeys, type Block, type EntryBody, type FactKey } from '../domain/types'
import { EntryActions } from './entry-actions'
import { useClassName } from './class-names'
import { useGlossary } from './glossary-context'
import { customFactIcon, factIcons } from './icon-maps'
import { EntryIcon } from './icons'
import { entrySourceOf, type EntrySource } from './pack-mark'
import { GlossaryTerm, GlossaryText, RulesText } from './term'
import { damageGlyphs } from '@/shared/ui/glyphs/damage-types'
import { ScrollGlyph } from '@/shared/ui/glyphs/drawings/scroll'
import { WordGlyph } from '@/shared/ui/glyphs/word-glyph'

const isFactKey = (key: string): key is FactKey => (factKeys as readonly string[]).includes(key)
const capitalize = (value: string) => value.charAt(0).toLocaleUpperCase() + value.slice(1)

export function Blocks({ blocks, selfId }: { blocks: Block[]; selfId: string }) {
  return (
    <>
      {blocks.map((block, index) => {
        if (block.t === 'p')
          return (
            <p key={index}>
              {block.lead && (
                <strong className="gl-lead-in">
                  <RulesText text={block.lead} selfId={selfId} />{' '}
                </strong>
              )}
              <RulesText text={block.x} selfId={selfId} />
            </p>
          )
        if (block.t === 'ul')
          return (
            <ul key={index}>
              {block.items.map((item, i) => (
                <li key={i}>
                  <RulesText text={item} selfId={selfId} />
                </li>
              ))}
            </ul>
          )
        return (
          <div key={index} className="gl-table-wrap">
            {block.caption && (
              <p className="gl-table-caption" aria-hidden="true">
                {block.caption}
              </p>
            )}
            <LedgerFrame label={block.caption ?? (block.head ?? block.rows[0] ?? []).join(', ')}>
              <table className="ledger gl-table">
                {block.caption && <caption className="visually-hidden">{block.caption}</caption>}
                {block.head && (
                  <thead>
                    <tr>
                      {block.head.map((cell, i) => (
                        <th key={i} scope="col">
                          {cell}
                        </th>
                      ))}
                    </tr>
                  </thead>
                )}
                <tbody>
                  {block.rows.map((row, r) => (
                    <tr key={r}>
                      {row.map((cell, c) => (
                        <td key={c}>
                          <RulesText text={cell} selfId={selfId} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </LedgerFrame>
          </div>
        )
      })}
    </>
  )
}

function Facts({
  facts,
  selfId,
}: {
  facts: { key: string; label: string; value: string }[]
  selfId: string
}) {
  const { t } = useTranslation()
  if (!facts.length) return null
  return (
    <section className="gl-facts" aria-label={t('glossary.facts')}>
      <dl>
        {facts.map((fact, index) => {
          const Icon = isFactKey(fact.key) ? factIcons[fact.key] : customFactIcon
          return (
            <div key={index} className="gl-fact">
              <dt>
                <Icon size={18} aria-hidden="true" />
                {fact.label}
              </dt>
              <dd>
                <RulesText text={fact.value} selfId={selfId} />
              </dd>
            </div>
          )
        })}
      </dl>
    </section>
  )
}

const isDamage = (type: string): type is keyof typeof damageGlyphs => type in damageGlyphs

function SpellBlock({ entry, body }: { entry: GlossaryEntry; body: EntryBody }) {
  const { t } = useTranslation()
  const className = useClassName()
  const glossary = useGlossary()
  const meta = entry.spell
  const stats = body.spell
  if (!meta || !stats) return null
  const school = t(`glossary.school.${meta.school}`)
  const line =
    meta.level === 0
      ? capitalize(t('glossary.spell.cantrip', { school }))
      : capitalize(t('glossary.spell.level', { school, level: meta.level }))
  const components = ['V', 'S', 'M'].filter((c) => stats.components.includes(c)).join(', ')
  const nameOf = (id: string) => glossary?.catalog?.byId.get(id)?.name ?? id
  return (
    <section className="gl-spell">
      <p className="gl-spell-line">{line}</p>
      <dl className="gl-statline">
        <div>
          <dt>{t('glossary.spell.time')}</dt>
          <dd>{stats.time}</dd>
        </div>
        <div>
          <dt>{t('glossary.spell.range')}</dt>
          <dd>{stats.range}</dd>
        </div>
        <div>
          <dt>{t('glossary.spell.components')}</dt>
          <dd>{components}</dd>
        </div>
        <div>
          <dt>{t('glossary.spell.duration')}</dt>
          <dd>
            {meta.concentration && stats.duration.match(/^(Concentration|Concentración)/) ? (
              <GlossaryTerm id="rule.concentration">{stats.duration}</GlossaryTerm>
            ) : (
              stats.duration
            )}
          </dd>
        </div>
      </dl>
      {stats.material && (
        <p className="gl-spell-material">
          {t('glossary.spell.material', { material: stats.material })}
        </p>
      )}
      <ul className="gl-spell-traits">
        {meta.ritual && (
          <li>
            <GlossaryTerm id="rule.ritual">{t('glossary.spell.ritual')}</GlossaryTerm>
          </li>
        )}
        {stats.attack && (
          <li>
            <GlossaryTerm id="rule.spell-attack">
              {t(stats.attack === 'melee' ? 'glossary.spell.melee' : 'glossary.spell.ranged')}
            </GlossaryTerm>
          </li>
        )}
        {stats.save && (
          <li>
            <GlossaryTerm id="rule.saving-throw">
              {t('glossary.spell.saveValue', { ability: nameOf(`ability.${stats.save}`) })}
            </GlossaryTerm>
          </li>
        )}
        {stats.damage?.map((type) => (
          <li key={type}>
            {isDamage(type) && <WordGlyph icon={damageGlyphs[type]} />}
            <GlossaryTerm id={`damage.${type}`}>{nameOf(`damage.${type}`)}</GlossaryTerm>
          </li>
        ))}
      </ul>
      <p className="gl-spell-classes">
        <span>{t('glossary.spell.classes')}: </span>
        {meta.classes.map((c) => className('class', c)).join(', ')}
      </p>
    </section>
  )
}

function HouseRule({ rule }: { rule: HomebrewEntry }) {
  const { t } = useTranslation()
  return (
    <aside className="gl-house" aria-label={t('glossary.houseRule')}>
      <div className="gl-house-head">
        <p className="gl-house-title">
          <ScrollGlyph size={18} aria-hidden="true" /> {t('glossary.houseRule')}:{' '}
          <GlossaryTerm id={`homebrew.${rule.id}`}>{rule.name}</GlossaryTerm>
        </p>
        <EntryActions target={{ homebrew: rule }} />
      </div>
      {rule.summary && (
        <p>
          <GlossaryText text={rule.summary} />
        </p>
      )}
      {homebrewParagraphs(rule.body).map((paragraph, index) => (
        <p key={index} className="preserve-lines">
          <GlossaryText text={paragraph} />
        </p>
      ))}
    </aside>
  )
}

export type EntryArticleProps = {
  entry: GlossaryEntry
  body: EntryBody | undefined
  houseRules?: HomebrewEntry[]
  headingLevel: 1 | 2
  headingRef?: Ref<HTMLHeadingElement>
  compact?: boolean
  /** The reference sheet shows the headword as its dialog title instead. */
  hideHeadword?: boolean
}

function sourceLine(t: TFunction, source: EntrySource) {
  switch (source.kind) {
    case 'pack':
      return source.page
        ? t('glossary.sourcePack', { pack: source.pack, page: source.page })
        : source.pack
    case 'srd2014':
      return t('glossary.legacySource', { page: source.page })
    case 'changed':
      return t('glossary.sourceChanged', { page: source.page, pack: source.pack })
    case 'base':
      return source.pack
    case 'srd':
      return t('glossary.source', { page: source.page })
  }
}

/** One dictionary entry: headword, gloss, quick facts, rules text, house rules and 2014 rule. */
export function EntryArticle({
  entry,
  body,
  houseRules = [],
  headingLevel,
  headingRef,
  compact,
  hideHeadword,
}: EntryArticleProps) {
  const { t, i18n } = useTranslation()
  const className = useClassName()
  const glossary = useGlossary()
  // RYT-174, RYT-187, RYT-197: each entry cites the pack it comes from; only SRD text cites the SRD.
  const origins = usePackOrigins()
  const language = i18n.resolvedLanguage === 'en' ? 'en' : 'es'
  const source = body
    ? entrySourceOf(entry, body.page, {
        packs: glossary?.packs ?? [],
        language,
        origin: entryOriginById(origins, entry.id),
        basePack: origins.title?.[language] ?? '',
      })
    : null
  const homebrew = entry.homebrew
  const facts = homebrew
    ? homebrew.facts.map((f) => ({ key: 'custom', label: f.label, value: f.value }))
    : (body?.facts ?? []).map(([key, value]) => ({
        key,
        label: t(`glossary.fact.${key}`),
        value,
      }))
  const otherLanguage = i18n.resolvedLanguage === 'en' ? 'es' : 'en'
  const lead = homebrew ? homebrew.summary : entry.category === 'condition' ? body?.summary : null
  const attached = homebrew?.srd_ref ? glossary?.catalog?.byId.get(homebrew.srd_ref) : undefined
  return (
    <article className="gl-entry" data-compact={compact || undefined} lang={i18n.resolvedLanguage}>
      <header className="gl-entry-head">
        <div className="gl-entry-kind">
          <EntryIcon entry={entry} size={entry.category === 'condition' ? 36 : 28} />
          <span>{t(`glossary.cat.${entry.category}`)}</span>
          {entry.edition === '2014' && (
            <span className="gl-edition">{t('glossary.edition2014')}</span>
          )}
          {entry.edition === 'homebrew' && (
            <span className="gl-edition">{t('glossary.homebrewTag')}</span>
          )}
          <div className="gl-entry-actions">
            <PinSlot kind="rule" id={entry.id} name={entry.name} />
            {homebrew ? (
              <EntryActions target={{ homebrew }} />
            ) : (
              // The reference sheet is for quick reading: house rules start from the page.
              !compact && <EntryActions target={{ srd: { id: entry.id, name: entry.name } }} />
            )}
          </div>
        </div>
        {!hideHeadword && (
          <Title order={headingLevel} className="gl-headword" ref={headingRef} tabIndex={-1}>
            {entry.name}
          </Title>
        )}
        {entry.otherName && entry.otherName !== entry.name && (
          <p className="gl-gloss">
            {t('glossary.otherName')} <span lang={otherLanguage}>{entry.otherName}</span>
          </p>
        )}
      </header>
      {lead && (
        <p className="gl-summary">
          <GlossaryText text={lead} selfId={entry.id} />
        </p>
      )}
      {attached && (
        <p className="gl-attached">
          {t('glossary.houseRuleFor')} <GlossaryTerm id={attached.id}>{attached.name}</GlossaryTerm>
        </p>
      )}
      {body && <SpellBlock entry={entry} body={body} />}
      {entry.feature && (
        <p className="gl-spell-line">
          {entry.feature.subclass
            ? t('glossary.feature.subclassLine', {
                subclass: className('subclass', entry.feature.subclass),
                className: className('class', entry.feature.classKey),
                level: entry.feature.level,
              })
            : t('glossary.feature.line', {
                className: className('class', entry.feature.classKey),
                level: entry.feature.level,
              })}
        </p>
      )}
      <Facts facts={facts} selfId={entry.id} />
      <div className="gl-prose">
        {homebrew
          ? homebrewParagraphs(homebrew.body).map((paragraph, index) => (
              <p key={index} className="preserve-lines">
                <GlossaryText text={paragraph} selfId={entry.id} />
              </p>
            ))
          : body && <Blocks blocks={body.blocks} selfId={entry.id} />}
      </div>
      {houseRules.map((rule) => (
        <HouseRule key={rule.id} rule={rule} />
      ))}
      {body?.legacy && (
        <Accordion className="gl-legacy" chevronPosition="left" variant="default">
          <Accordion.Item value="legacy">
            <Accordion.Control>
              <span className="gl-legacy-title">{t('glossary.legacy')}</span>
              <span className="gl-legacy-hint">{t('glossary.legacyHint')}</span>
            </Accordion.Control>
            <Accordion.Panel>
              <div className="gl-prose">
                <Blocks blocks={body.legacy.blocks} selfId={entry.id} />
              </div>
              <p className="gl-source">{t('glossary.legacySource', { page: body.legacy.page })}</p>
            </Accordion.Panel>
          </Accordion.Item>
        </Accordion>
      )}
      {source && <p className="gl-source">{sourceLine(t, source)}</p>}
    </article>
  )
}
