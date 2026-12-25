import { useRef, useState } from 'react'
import { ActionIcon, Menu, Switch, Title, VisuallyHidden } from '@mantine/core'
import {
  Archive,
  ArrowUpCircle,
  ChevronDown,
  Ellipsis,
  EyeOff,
  Link2,
  Maximize2,
  PackagePlus,
  Pencil,
  Radio,
  Unlink,
  UserRound,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useCampaign } from '@/features/campaigns'
import { PortraitPlate } from '@/features/inventory'
import { formatGp } from '@/shared/lib/money'
import { useStashTools } from '@/shared/ui/stash-context'
import { useCharacterAction } from '../api'
import type { Character } from '../domain/character'
import type { PartyMember } from '../domain/party'
import type { SheetSummary } from '../domain/sheet'
import { useFaceEmblemOf } from './class-emblem'
import { conditionGlyphs } from '@/shared/ui/glyphs/conditions'
import { HealthTube } from '@/shared/ui/health-tube'
import { DmCounters, type ResourceError } from './party-counters'
import { lineFields, useClassLevel } from './party-ledger'
import { partyLineState, type PartyLineState } from './party-line-state'
import { SheetDraft } from './sheet-draft'
import { BackpackGlyph } from '@/shared/ui/glyphs/drawings/backpack'
import { SackGlyph } from '@/shared/ui/glyphs/drawings/sack'
import { ScrollGlyph } from '@/shared/ui/glyphs/drawings/scroll'
import { TargetGlyph } from '@/shared/ui/glyphs/drawings/target'
import { TiredEyeGlyph } from '@/shared/ui/glyphs/drawings/tired-eye'
import './figure-medal.css'
import './party-line.css'

/**
 * RYT-262 (B1): one line per character for the DM: portrait, name, class and level, life, armour,
 * conditions and concentration. The name is the button and its press area is the whole line;
 * pressing it unfolds the counters in place. Several lines can be open. The unfolded part stays
 * mounted while closed, so a change still on its way reports its error.
 */
export function DmLine({
  character,
  summary,
  live,
  reading,
  portrait,
  owner,
  onAssign,
  onResources,
  onArchive,
  onShareError,
  onShareSaved,
  onResourceError,
}: {
  character: Character
  summary: SheetSummary | undefined
  live: PartyMember | undefined
  /** What tells the class is on its first reading. */
  reading: boolean
  portrait: string | null | undefined
  /** The Player's display name, or null when unknown. */
  owner: string | null
  onAssign: (target: HTMLElement) => void
  onResources: (target: HTMLElement) => void
  onArchive: (target: HTMLElement) => void
  onShareError: () => void
  onShareSaved: () => void
  onResourceError: (error: ResourceError) => void
}) {
  const faceEmblem = useFaceEmblemOf()
  const { t, i18n } = useTranslation()
  const classLevel = useClassLevel()
  const campaign = useCampaign()
  const [open, setOpen] = useState(false)
  const line = useRef<HTMLElement>(null)
  const resources = character.character_resources
  const state = partyLineState({
    summary,
    live,
    exhaustion: resources.exhaustion,
    partyLevel: campaign.party_level,
    open,
  })
  const nameId = `character-${character.id}`
  const panelId = `party-open-${character.id}`
  const sheetPath = `/campaign/${campaign.id}/party/${character.id}`
  // What unfolds under the bottom bar or the end of the screen comes into sight.
  const reveal = (behavior: ScrollBehavior) =>
    line.current?.scrollIntoView({ block: 'nearest', behavior })
  return (
    <article
      ref={line}
      className="party-line"
      data-open={open || undefined}
      aria-labelledby={nameId}
    >
      <div className="party-line-row">
        {/* A closed line is one press area; open, its portrait opens the viewer. */}
        <div className="party-line-face" inert={!open}>
          <PortraitPlate
            campaignId={campaign.id}
            characterId={character.id}
            name={character.name}
            path={portrait}
            emblem={faceEmblem(state.classKey, reading)}
          />
          <span className="party-line-zoom" aria-hidden="true">
            <Maximize2 size={11} />
          </span>
        </div>
        <Title order={2} className="party-line-name user-copy">
          <button
            type="button"
            id={nameId}
            className="party-line-toggle"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => {
              setOpen(!open)
              if (!open) requestAnimationFrame(() => reveal('auto'))
            }}
          >
            {character.name}
          </button>
        </Title>
        {state.role && (
          <p className="party-line-role user-copy">
            {classLevel(state.role.classKey, state.role.classLabel, state.role.level)}
          </p>
        )}
        {state.draft ? (
          <div className="party-line-draft">
            <SheetDraft
              character={character}
              started={state.draft.started}
              path={sheetPath}
              quiet
            />
          </div>
        ) : (
          <Life life={state.life} />
        )}
        {state.armorClass !== null && (
          <span
            className="party-line-ac figure-medal"
            data-shape="shield"
            role="img"
            aria-label={t('party.liveAc', { value: state.armorClass })}
          >
            <span aria-hidden="true">{state.armorClass}</span>
          </span>
        )}
        <Marks name={character.name} state={state} />
        <dl className="party-line-values">
          {lineFields.map(({ field, icon: Icon, short }) => (
            <div key={field}>
              <dt>
                <Icon size={18} aria-hidden="true" />
                <VisuallyHidden>{t(short)}</VisuallyHidden>
              </dt>
              <dd>
                {field === 'gold'
                  ? formatGp(resources.gold, i18n.language)
                  : resources[field].toLocaleString(i18n.language)}
              </dd>
            </div>
          ))}
        </dl>
        <ChevronDown size={18} className="party-line-chevron" aria-hidden="true" />
        <CharacterMenu
          character={character}
          sheetPath={sheetPath}
          itemPath={`/campaign/${campaign.id}/members?panel=items&create=${character.id}`}
          inventoryPath={`/campaign/${campaign.id}/inventory?character=${character.id}`}
          onAssign={onAssign}
          onResources={onResources}
          onArchive={onArchive}
        />
      </div>
      <div
        id={panelId}
        className="party-line-panel"
        hidden={!open}
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget) reveal('smooth')
        }}
      >
        <div className="party-line-unfolded">
          <DmCounters character={character} campaignId={campaign.id} onError={onResourceError} />
          <div className="party-line-foot">
            {state.sharesLive !== null && (
              <LiveShareToggle
                campaignId={campaign.id}
                characterId={character.id}
                name={character.name}
                shared={state.sharesLive}
                onError={onShareError}
                onSuccess={onShareSaved}
              />
            )}
            <Link
              to={sheetPath}
              className="party-quiet-link btn btn-quiet"
              aria-label={t('party.openSheetOf', { name: character.name })}
            >
              {t('party.openSheet')}
            </Link>
            <p className="party-line-owner user-copy" data-free={!character.user_id || undefined}>
              <UserRound size={16} aria-hidden="true" />
              {character.user_id
                ? t('characters.playerName', { name: owner ?? t('characters.assigned') })
                : t('characters.unassigned')}
            </p>
          </div>
        </div>
      </div>
    </article>
  )
}

/** The hit points and their bar; an empty bar keeps the place while they are not known. */
function Life({ life }: { life: PartyLineState['life'] }) {
  const { t } = useTranslation()
  if (!life)
    return (
      <div className="party-line-life">
        <HealthTube className="party-line-meter" current={0} max={null} size="line" />
      </div>
    )
  const label = [
    t('sheet.hpValue', { current: life.current, max: life.max }),
    life.temp > 0 ? t('party.liveTemp', { value: life.temp }) : null,
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <div className="party-line-life">
      <span className="party-line-hp" role="img" aria-label={label}>
        <span className="party-line-now">{life.current}</span>/{life.max}
        {life.temp > 0 && <span className="party-line-temp">+{life.temp}</span>}
      </span>
      <HealthTube
        className="party-line-meter"
        current={life.current}
        max={life.max}
        temp={life.temp}
        tone={life.tone}
      />
    </div>
  )
}

/** The level-up that waits, concentration, conditions and exhaustion: an icon and its word each. */
function Marks({ name, state }: { name: string; state: PartyLineState }) {
  const { t, i18n } = useTranslation()
  const { levelUp, concentration, conditions, moreConditions, exhaustion } = state
  if (levelUp === null && !concentration && conditions.length === 0 && exhaustion === null)
    return null
  return (
    <div className="party-line-marks">
      {levelUp !== null && (
        <p className="party-line-mark" data-kind="levelup">
          <ArrowUpCircle size={18} aria-hidden="true" />
          <span className="party-line-mark-full">{t('party.levelUpTo', { level: levelUp })}</span>
          <span className="party-line-mark-short" aria-hidden="true">
            {t('party.levelUpShort', { level: levelUp })}
          </span>
        </p>
      )}
      {concentration && (
        <p className="party-line-mark user-copy" data-kind="concentration">
          <TargetGlyph size={20} aria-hidden="true" />
          <span aria-hidden="true">{concentration}</span>
          <VisuallyHidden>{t('party.liveConcentration', { spell: concentration })}</VisuallyHidden>
        </p>
      )}
      {conditions.length > 0 && (
        <ul className="party-line-conditions" aria-label={t('party.liveConditions', { name })}>
          {conditions.map((condition) => {
            const Icon = conditionGlyphs[condition]
            return (
              <li key={condition} className="party-line-mark" data-kind="condition">
                <Icon size={20} aria-hidden="true" />
                {t(`srd.condition.${condition}`)}
              </li>
            )
          })}
          {moreConditions.length > 0 && (
            <li className="party-line-mark" data-kind="condition">
              <span aria-hidden="true">
                {t('centre.party.moreConditions', { count: moreConditions.length })}
              </span>
              <VisuallyHidden>
                {moreConditions.map((condition) => t(`srd.condition.${condition}`)).join(', ')}
              </VisuallyHidden>
            </li>
          )}
        </ul>
      )}
      {exhaustion !== null && (
        <p className="party-line-mark" data-kind="exhaustion">
          <TiredEyeGlyph size={20} aria-hidden="true" />
          {t('characters.exhaustion')} {exhaustion.toLocaleString(i18n.language)}
        </p>
      )}
    </div>
  )
}

/** DM-only per-character switch for RYT-031 live sharing. Optimistic while the RPC runs. */
function LiveShareToggle({
  campaignId,
  characterId,
  name,
  shared,
  onError,
  onSuccess,
}: {
  campaignId: string
  characterId: string
  name: string
  shared: boolean
  onError: () => void
  onSuccess: () => void
}) {
  const { t } = useTranslation()
  const action = useCharacterAction(campaignId)
  const on =
    action.isPending && action.variables?.kind === 'liveSharing' ? action.variables.enabled : shared
  return (
    <div className="live-share-toggle" data-on={on || undefined}>
      <Switch
        size="md"
        checked={on}
        label={t('party.shareLabel')}
        aria-label={`${t('party.shareLabel')} · ${name}`}
        title={t('party.shareToggle', { name })}
        aria-busy={action.isPending || undefined}
        thumbIcon={
          on ? <Radio size={12} aria-hidden="true" /> : <EyeOff size={12} aria-hidden="true" />
        }
        onChange={() => {
          if (action.isPending) return
          action.mutate({ kind: 'liveSharing', characterId, enabled: !on }, { onError, onSuccess })
        }}
      />
    </div>
  )
}

function CharacterMenu({
  character,
  sheetPath,
  itemPath,
  inventoryPath,
  onAssign,
  onResources,
  onArchive,
}: {
  character: Character
  sheetPath: string
  itemPath: string
  inventoryPath: string
  onAssign: (target: HTMLElement) => void
  onResources: (target: HTMLElement) => void
  onArchive: (target: HTMLElement) => void
}) {
  const { t } = useTranslation()
  const trigger = useRef<HTMLButtonElement>(null)
  const stash = useStashTools()
  return (
    <Menu position="bottom-end" withinPortal withInitialFocusPlaceholder={false}>
      <Menu.Target>
        <ActionIcon
          ref={trigger}
          variant="subtle"
          size={44}
          className="party-line-more"
          aria-label={t('characters.moreFor', { name: character.name })}
          title={t('common.moreActions')}
        >
          <Ellipsis size={20} aria-hidden="true" />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item
          component={Link}
          to={sheetPath}
          leftSection={<ScrollGlyph size={20} aria-hidden="true" />}
        >
          {t('party.openSheet')}
        </Menu.Item>
        <Menu.Item
          component={Link}
          to={inventoryPath}
          leftSection={<BackpackGlyph size={20} aria-hidden="true" />}
        >
          {t('party.openInventory')}
        </Menu.Item>
        <Menu.Item
          component={Link}
          to={itemPath}
          leftSection={<PackagePlus size={18} aria-hidden="true" />}
        >
          {t('store.createFor', { name: character.name })}
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item
          leftSection={<Pencil size={18} aria-hidden="true" />}
          onClick={() => trigger.current && onResources(trigger.current)}
        >
          {t('characters.edit')}
        </Menu.Item>
        <Menu.Item
          leftSection={
            character.user_id ? (
              <Unlink size={18} aria-hidden="true" />
            ) : (
              <Link2 size={18} aria-hidden="true" />
            )
          }
          onClick={() => trigger.current && onAssign(trigger.current)}
        >
          {t(character.user_id ? 'characters.unassign' : 'characters.assign')}
        </Menu.Item>
        {!character.user_id && stash && !stash.nothingOf(character.id) && (
          <Menu.Item
            leftSection={<SackGlyph size={20} aria-hidden="true" />}
            onClick={() => {
              trigger.current?.focus()
              stash.passAll(character)
            }}
          >
            {t('roster.pass')}
          </Menu.Item>
        )}
        {/* RYT-044: unassigned characters can be archived here; Player characters from the
            roster manager. */}
        {!character.user_id && (
          <Menu.Item
            leftSection={<Archive size={18} aria-hidden="true" />}
            onClick={() => trigger.current && onArchive(trigger.current)}
          >
            {t('roster.archive')}
          </Menu.Item>
        )}
      </Menu.Dropdown>
    </Menu>
  )
}
