import type { CSSProperties } from 'react'
import { Button, Title } from '@mantine/core'
import { Lock, Shield, Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useCampaign } from '@/features/campaigns'
import { GlossaryTerm, glossaryIds } from '@/features/glossary'
import { PortraitPlate } from '@/features/inventory'
import { TradeButton } from '@/features/trades'
import { formatGp } from '@/shared/lib/money'
import { useMainActionClaimed } from '@/shared/ui/main-action'
import type { Character } from '../domain/character'
import { hpTone, teammateLive, type PartyMember } from '../domain/party'
import type { Condition } from '../domain/srd'
import type { SheetSummary } from '../domain/sheet'
import { useFaceEmblemOf } from './class-emblem'
import { HpMeter } from './hp-meter'
import { exhaustionLevels, ledgerFields, useClassLevel } from './party-ledger'
import { knownClass } from './party-line-state'
import { SheetDraft } from './sheet-draft'
import { BackpackGlyph } from '@/shared/ui/glyphs/drawings/backpack'
import { HeartGlyph } from '@/shared/ui/glyphs/drawings/heart'
import { ScrollGlyph } from '@/shared/ui/glyphs/drawings/scroll'
import { TiredEyeGlyph } from '@/shared/ui/glyphs/drawings/tired-eye'
import { ArmorGlyph } from '@/shared/ui/glyphs/drawings/armor'
import './party.css'

/** RYT-097: the own character, led by its portrait: name on the art, then HP, AC, exhaustion,
 * the purse and the way into the sheet. */
export function HeroPlate({
  character,
  summary,
  live,
  reading,
  portrait,
  sheetPath,
  inventoryPath,
}: {
  character: Character
  summary: SheetSummary | undefined
  live: PartyMember | undefined
  /** What tells the class is on its first reading. */
  reading: boolean
  portrait: string | null | undefined
  sheetPath: string
  inventoryPath?: string
}) {
  const faceEmblem = useFaceEmblemOf()
  const { t } = useTranslation()
  const classLevel = useClassLevel()
  const campaign = useCampaign()
  const nameId = `character-${character.id}`
  const complete = summary?.status === 'complete' ? summary : null
  const exhaustion = character.character_resources.exhaustion
  const claimed = useMainActionClaimed()
  return (
    <article className="party-hero" aria-labelledby={nameId}>
      <div className="party-hero-inner">
        <PortraitPlate
          className="party-plate-art party-hero-art"
          fit="whole"
          campaignId={campaign.id}
          characterId={character.id}
          name={character.name}
          path={portrait}
          emblem={faceEmblem(knownClass(summary, live), reading)}
        >
          <div className="party-plate-identity portrait-plate-words">
            <p className="eyebrow party-plate-eyebrow">{t('party.hero')}</p>
            <Title order={2} id={nameId} tabIndex={-1} className="party-plate-name user-copy">
              {character.name}
            </Title>
            {complete && (
              <p className="party-plate-sub user-copy">
                {classLevel(complete.class_key, complete.class_label, complete.level)}
              </p>
            )}
          </div>
        </PortraitPlate>
        <div className="party-plate-body party-hero-body">
          {complete && (
            <Vitals
              current={complete.current_hp}
              max={complete.max_hp}
              temp={complete.temp_hp}
              armorClass={complete.armor_class}
            />
          )}
          {summary?.status === 'draft' && (
            <SheetDraft
              character={character}
              started={Boolean(summary.class_label)}
              path={sheetPath}
              quiet={claimed}
            />
          )}
          <div className="party-hero-status">
            <ExhaustionDots level={exhaustion} labelled />
            <ConditionList name={character.name} conditions={live?.conditions ?? []} />
            <ConcentrationLine spell={live?.concentration ?? null} />
          </div>
          <Ledger character={character} />
          {summary?.status !== 'draft' && (
            <div className="party-hero-actions">
              <Button
                component={Link}
                to={sheetPath}
                variant={claimed ? 'default' : 'filled'}
                className="party-hero-sheet"
                leftSection={<ScrollGlyph size={20} aria-hidden="true" />}
                aria-describedby={nameId}
              >
                {t('sheet.view')}
              </Button>
              {inventoryPath && (
                <Link to={inventoryPath} className="party-quiet-link">
                  <BackpackGlyph size={20} aria-hidden="true" />
                  {t('party.openInventory')}
                </Link>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  )
}

/** RYT-097: a teammate as a 4:5 portrait card. Live state only when the DM shares it; the trade
 * icon sits on the portrait either way. */
export function TeammateCard({
  member,
  campaignId,
  portrait,
}: {
  member: PartyMember
  campaignId: string
  portrait: string | null | undefined
}) {
  const faceEmblem = useFaceEmblemOf()
  const { t } = useTranslation()
  const classLevel = useClassLevel()
  const live = teammateLive(member)
  const hidden = !member.shares_live
  const headingId = `teammate-${member.id}`
  const sub =
    member.sheet_status === 'complete'
      ? classLevel(member.class_key, member.class_label, member.level)
      : null
  const note = hidden
    ? t('party.liveHidden')
    : member.sheet_status === 'draft'
      ? t('party.liveDraft')
      : t('party.liveNoSheet')
  const hp = live
    ? [
        t('sheet.hpValue', { current: live.current, max: live.max }),
        live.temp > 0 ? t('party.liveTemp', { value: live.temp }) : null,
      ]
        .filter(Boolean)
        .join(', ')
    : ''
  return (
    <article
      className="party-mate"
      data-hidden={hidden || undefined}
      data-tone={live?.tone}
      aria-labelledby={headingId}
    >
      <PortraitPlate
        className="party-mate-art"
        campaignId={campaignId}
        characterId={member.id}
        name={member.name}
        path={portrait}
        emblem={faceEmblem(member.class_key)}
      >
        {live && (
          <span className="party-mate-band" aria-hidden="true">
            <span style={{ '--hp': `${live.ratio}%` } as CSSProperties} />
          </span>
        )}
        {hidden && (
          <span className="party-mate-lock" aria-hidden="true">
            <Lock size={16} />
          </span>
        )}
        <TradeButton partnerId={member.id} name={member.name} />
      </PortraitPlate>
      <div className="party-mate-body">
        <Title order={3} id={headingId} className="party-mate-name user-copy">
          {member.name}
        </Title>
        {sub && <p className="party-mate-sub user-copy">{sub}</p>}
        {live ? (
          <>
            <div className="party-mate-vitals">
              <span className="party-mate-hp" role="img" aria-label={hp}>
                <HeartGlyph size={17} aria-hidden="true" />
                <span aria-hidden="true">
                  {live.current}
                  <span className="party-mate-max">/{live.max}</span>
                </span>
                {live.temp > 0 && (
                  <span className="party-mate-temp" aria-hidden="true">
                    +{live.temp}
                  </span>
                )}
              </span>
              {live.armorClass !== null && (
                <span
                  className="party-mate-ac"
                  role="img"
                  aria-label={t('party.liveAc', { value: live.armorClass })}
                >
                  <ArmorGlyph size={17} aria-hidden="true" />
                  <span aria-hidden="true">{live.armorClass}</span>
                </span>
              )}
            </div>
            {live.exhaustion > 0 && <ExhaustionDots level={live.exhaustion} />}
            <ConditionList name={member.name} conditions={live.conditions} />
            <ConcentrationLine spell={live.concentration} />
          </>
        ) : (
          <p className="party-mate-note">{note}</p>
        )}
      </div>
    </article>
  )
}

/** HP as a large serif number with the maximum and temporary HP, an 8px meter and the AC seal. */
function Vitals({
  current,
  max,
  temp,
  armorClass,
}: {
  current: number
  max: number
  temp: number
  armorClass: number
}) {
  const { t } = useTranslation()
  const { ratio, tone } = hpTone(current, max)
  const tempRatio = Math.min(100 - ratio, Math.round((temp / Math.max(1, max)) * 100))
  const label = [
    t('sheet.hpValue', { current, max }),
    temp > 0 ? t('party.liveTemp', { value: temp }) : null,
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <div className="party-vitals" data-tone={tone}>
      <div className="party-vitals-hp">
        <div className="party-hp" role="img" aria-label={label}>
          <HeartGlyph
            className="party-hp-heart"
            style={{ fill: 'currentColor' }}
            aria-hidden="true"
          />
          <span className="party-hp-now" aria-hidden="true">
            {current}
          </span>
          <span className="party-hp-max" aria-hidden="true">
            /{max}
          </span>
          {temp > 0 && (
            <span className="party-hp-temp" aria-hidden="true">
              {t('party.liveTemp', { value: temp })}
            </span>
          )}
        </div>
        <HpMeter ratio={ratio} tempRatio={tempRatio} tone={tone} />
      </div>
      <AcSeal value={armorClass} />
    </div>
  )
}

/** Armor class as a shield seal with the number inside and the abbreviation under it. */
function AcSeal({ value }: { value: number }) {
  const { t } = useTranslation()
  return (
    <span className="party-seal" role="img" aria-label={t('party.liveAc', { value })}>
      <span className="party-seal-shield" aria-hidden="true">
        <Shield strokeWidth={1.5} />
        <span className="party-seal-value">{value}</span>
      </span>
      <span className="party-seal-label" aria-hidden="true">
        {t('party.acShort')}
      </span>
    </span>
  )
}

/** Read-only exhaustion: a flame and six dots, filled up to the level. */
function ExhaustionDots({ level, labelled = false }: { level: number; labelled?: boolean }) {
  const { t } = useTranslation()
  return (
    <span
      className="party-dots"
      data-active={level > 0 || undefined}
      role="img"
      aria-label={t('characters.exhaustionLevel', { level })}
    >
      <TiredEyeGlyph size={18} aria-hidden="true" />
      {labelled && (
        <span className="party-dots-label" aria-hidden="true">
          {t('characters.exhaustion')}
        </span>
      )}
      <span className="party-dots-row" aria-hidden="true">
        {Array.from({ length: exhaustionLevels }, (_, index) => (
          <span key={index} data-filled={index < level || undefined} />
        ))}
      </span>
      {level > exhaustionLevels && (
        <span className="party-dots-more" aria-hidden="true">
          {level}
        </span>
      )}
    </span>
  )
}

/** RYT-135: the spell a character concentrates on, where the party can already read its conditions. */
function ConcentrationLine({ spell }: { spell: string | null }) {
  const { t } = useTranslation()
  if (!spell) return null
  return (
    <p className="party-concentration">
      <Sparkles size={14} aria-hidden="true" />
      <span className="user-copy">{t('party.liveConcentration', { spell })}</span>
    </p>
  )
}

function ConditionList({ name, conditions }: { name: string; conditions: Condition[] }) {
  const { t } = useTranslation()
  if (conditions.length === 0) return null
  return (
    <ul className="party-conditions" aria-label={t('party.liveConditions', { name })}>
      {conditions.map((condition) => (
        <li key={condition}>
          <GlossaryTerm id={glossaryIds.condition(condition)}>
            {t(`srd.condition.${condition}`)}
          </GlossaryTerm>
        </li>
      ))}
    </ul>
  )
}

/** The purse as a three-column ledger: gold, water and rations. */
function Ledger({ character }: { character: Character }) {
  const { t, i18n } = useTranslation()
  return (
    <dl className="party-ledger">
      {ledgerFields.map(({ field, icon: Icon, short }) => (
        <div key={field} className="party-ledger-cell" data-kind={field}>
          <dt>
            <Icon size={16} aria-hidden="true" />
            {t(short)}
          </dt>
          <dd className="party-ledger-value">
            {field === 'gold'
              ? formatGp(character.character_resources.gold, i18n.language)
              : character.character_resources[field].toLocaleString(i18n.language)}
          </dd>
        </div>
      ))}
    </dl>
  )
}
