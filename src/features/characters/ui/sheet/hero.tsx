import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Button,
  Popover,
  Select,
  SimpleGrid,
  Switch,
  Text,
  TextInput,
  Title,
  Tooltip,
  UnstyledButton,
} from '@mantine/core'
import { Focus, Pencil, Sparkles, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { localizedName } from '@/shared/lib/translations'
import { GlossaryTerm } from '@/features/glossary'
import { PortraitPlate } from '@/features/inventory'
import { FEET_PER_SQUARE } from '@/shared/lib/distance'
import { signedWith, withMinus } from '@/shared/lib/signed'
import { useDistanceFormat } from '@/shared/lib/use-distance'
import {
  chooseBackground,
  chooseClass,
  chooseSpecies,
  withBackgroundFacts,
} from '../../domain/creation'
import {
  backgroundDefFor,
  offeredBackgrounds,
  offeredSpecies,
  speciesDefFor,
  type BackgroundDef,
  type SpeciesDef,
} from '../../domain/origin-catalog'
import {
  applyHp,
  defaultArmorClass,
  passivePerception,
  proficiencyBonus,
  signed,
  speedFormula,
  type StatBreakdown,
} from '../../domain/rules'
import { classDefFor, offeredClasses, subclassesFor } from '../../domain/class-catalog'
import {
  useClassCatalog,
  useClassDefName,
  useOriginCatalog,
  useOriginNames,
} from '../class-catalog'
import { SubclassFields } from './subclass-fields'
import { useFaceEmblemOf } from '../class-emblem'
import { HpField } from '../hp-field'
import { HealthTube } from '@/shared/ui/health-tube'
import { deathState, deathWords, toneOf } from './hp-tone'
import { Pips } from './pips'
import { HpDialog, type HpMode } from './vitals-panel'
import { Stepper } from './widgets'
import { LockedLevel } from '../level-up/locked-level'
import { ClassesState } from '../creation/classes-state'
import type { PanelProps } from './panel-types'
import '../figure-medal.css'
import '../plate-ground.css'
import type { Vitals } from '../../domain/sheet'
import { packWhenShared, withPack } from '../../domain/pack-label'
import { ArmorGlyph } from '@/shared/ui/glyphs/drawings/armor'
import { CrossedSwordsGlyph } from '@/shared/ui/glyphs/drawings/crossed-swords'
import { HeartGlyph } from '@/shared/ui/glyphs/drawings/heart'
import { TiredEyeGlyph } from '@/shared/ui/glyphs/drawings/tired-eye'
import { WordGlyph } from '@/shared/ui/glyphs/word-glyph'

type HeroProps = PanelProps & {
  exhaustion: number | undefined
  name: string
  subtitle: string
  /** Why the sheet is read-only, when it is. */
  note: string | null
  /** RYT-247: the line that says the new character is ready, under the name. */
  ready?: ReactNode
}

/** What a stat shows, its number and the line under it, for the name of its button. */
const shownStat = (value: string, note: string | false | undefined) =>
  note ? `${value} ${note}` : value

function StatPopover({
  label,
  title,
  breakdown,
  signedBase,
  write = String,
  children,
}: {
  label: string
  title: string
  breakdown: StatBreakdown
  signedBase?: boolean
  /** Writes a size without its sign; the plain number by default. */
  write?: (size: number) => string
  children: ReactNode
}) {
  const { t, i18n } = useTranslation()
  const [pinned, setPinned] = useState(false)
  const [hovered, setHovered] = useState(false)
  const opened = pinned || hovered
  return (
    <Popover
      opened={opened}
      onChange={(next) => {
        if (!next) {
          setPinned(false)
          setHovered(false)
        }
      }}
      onDismiss={() => {
        setPinned(false)
        setHovered(false)
      }}
      transitionProps={{ duration: 0 }}
      withinPortal
      position="bottom"
      middlewares={{ flip: true, shift: true }}
      width={260}
    >
      <Popover.Target>
        <UnstyledButton
          type="button"
          className="stat-breakdown-trigger"
          aria-label={label}
          aria-expanded={opened}
          onClick={() => setPinned((current) => !current)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && opened) {
              event.stopPropagation()
              setPinned(false)
              setHovered(false)
            }
          }}
          onPointerEnter={(event) => {
            if (event.pointerType === 'mouse') setHovered(true)
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === 'mouse') setHovered(false)
          }}
        >
          {children}
        </UnstyledButton>
      </Popover.Target>
      <Popover.Dropdown
        maw="calc(100vw - 24px)"
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') setHovered(true)
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === 'mouse') setHovered(false)
        }}
      >
        <div className="stat-breakdown">
          <Text size="xs" fw={600} className="stat-breakdown-title">
            {title}
          </Text>
          <dl className="stat-breakdown-list">
            {breakdown.parts.map((part, index) => (
              <div key={part.key} className="stat-breakdown-row">
                <dt className="user-copy">
                  {part.item
                    ? localizedName(part.item, i18n.language)
                    : (part.label ?? t(part.labelKey as 'panel.mod.base'))}
                </dt>
                <dd>
                  {index === 0 && !signedBase
                    ? withMinus(write(part.value))
                    : signedWith(part.value, write)}
                </dd>
              </div>
            ))}
            <div className="stat-breakdown-row stat-breakdown-total">
              <dt>{t('panel.mod.total')}</dt>
              <dd>
                {signedBase
                  ? signedWith(breakdown.total, write)
                  : withMinus(write(breakdown.total))}
              </dd>
            </div>
          </dl>
        </div>
      </Popover.Dropdown>
    </Popover>
  )
}

/** RYT-090 hero: the portrait plate leads, with the name on it. Under it one ruled page: the hit
 * points in their tube, armour class and initiative in their medals and the other figures (RYT-272). */
export function SheetHero(props: HeroProps) {
  const faceEmblem = useFaceEmblemOf()
  const { t } = useTranslation()
  const { build, vitals, maxHp, level, canEdit, editing, pending, locked, commit, speed } = props
  const distance = useDistanceFormat()
  // The unit is written smaller and may go under its figure: "casillas" is wider than the cell.
  const [speedFigure, speedUnit] = distance.format(speed.total).split('\u00a0')
  const speedNote = speed.modified && speedFormula(speed.parts, distance.value)
  const [mode, setMode] = useState<HpMode | null>(null)
  const [undo, setUndo] = useState<{ before: Vitals; text: string } | null>(null)
  // RYT-134: the marker just ended by hand, offered back for a few seconds.
  const [ended, setEnded] = useState<string | null>(null)
  const endButton = useRef<HTMLButtonElement>(null)
  const undoButton = useRef<HTMLButtonElement>(null)
  const focusUndo = useRef(false)
  const focusEnd = useRef(false)
  const opener = useRef<HTMLElement | null>(null)
  const current = Math.min(vitals.current_hp, maxHp)
  const tone = toneOf(current, maxHp)
  const canChangeHp = canEdit && !editing && !locked
  const open = (next: HpMode, target: HTMLElement) => {
    opener.current = target
    setMode(next)
  }
  const close = () => {
    setMode(null)
    requestAnimationFrame(() => opener.current?.focus())
  }
  const inspired = vitals.heroic_inspiration
  const dying = current === 0 && vitals.current_hp === 0
  useEffect(() => {
    if (!ended) return
    const timer = setTimeout(() => {
      // The offer runs out: said politely, and focus is not left on a control that goes away.
      if (undoButton.current && document.activeElement === undoButton.current)
        document.getElementById('sheet-name')?.focus()
      props.say(t('cast.marker.undoGone'))
      setEnded(null)
    }, 12_000)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended])
  // Focus follows the marker: to "Deshacer" once the marker is ended, back to "Terminar" once
  // it is restored (the control that was pressed is gone in both cases).
  useEffect(() => {
    if (ended && focusUndo.current) {
      undoButton.current?.focus()
      focusUndo.current = false
    }
    if (!ended && vitals.concentration && focusEnd.current) {
      endButton.current?.focus()
      focusEnd.current = false
    }
  }, [ended, vitals.concentration])
  // The undo offer fades from the screen after a while; the next HP change replaces it.
  useEffect(() => {
    if (!undo) return
    const timer = setTimeout(() => setUndo(null), 12_000)
    return () => clearTimeout(timer)
  }, [undo])
  const hpText = (values: Vitals) =>
    `${Math.min(values.current_hp, maxHp)}/${maxHp}${values.temp_hp > 0 ? ` +${values.temp_hp}` : ''}`
  const hpActions = [
    { mode: 'damage' as const, label: t('sheet.damage'), icon: CrossedSwordsGlyph },
    { mode: 'heal' as const, label: t('sheet.heal'), icon: HeartGlyph },
    { mode: 'temp' as const, label: t('sheet.setTemp'), icon: ArmorGlyph },
  ]
  const figure = (
    <span className="sheet-health-figure" aria-hidden="true">
      <span className="hp-current">{current}</span>
      <span className="hp-max">/{maxHp}</span>
    </span>
  )
  return (
    <section className="panel-hero" aria-labelledby="sheet-name">
      <PortraitPlate
        className="sheet-plate"
        fit="whole"
        campaignId={props.campaignId}
        characterId={props.characterId}
        name={props.name}
        path={props.sheet.portrait_path ?? null}
        editable={canEdit}
        emblem={faceEmblem(build.classKey)}
        artSubject={{
          kind: 'character',
          name: props.name,
          traits: [
            build.speciesKey === 'custom' || !build.speciesKey
              ? build.speciesLabel
              : build.speciesKey,
            build.classKey,
          ],
          details: build.appearance,
        }}
      >
        <div className="sheet-plate-identity portrait-plate-words">
          <Title order={1} id="sheet-name" className="user-copy" tabIndex={-1}>
            {props.name}
          </Title>
          <Text className="sheet-plate-sub user-copy preserve-lines">{props.subtitle}</Text>
          {props.ready}
        </div>
        {canEdit ? (
          <Tooltip
            label={t('sheet.inspirationHint')}
            multiline
            w={240}
            position="bottom-end"
            events={{ hover: true, focus: true, touch: true }}
          >
            <UnstyledButton
              className="sheet-inspiration btn btn-leather"
              aria-label={t('sheet.inspiration')}
              aria-pressed={inspired}
              onClick={() => commit({ ...vitals, heroic_inspiration: !inspired })}
            >
              <Sparkles size={18} aria-hidden="true" />
              <span aria-hidden="true">{t('sheet.inspirationShort')}</span>
            </UnstyledButton>
          </Tooltip>
        ) : (
          inspired && (
            <span className="sheet-inspiration" role="img" aria-label={t('sheet.inspiration')}>
              <Sparkles size={18} aria-hidden="true" />
              <span aria-hidden="true">{t('sheet.inspirationShort')}</span>
            </span>
          )
        )}
      </PortraitPlate>
      <div className="sheet-vitals">
        <div className="sheet-health">
          <div className="sheet-health-words">
            <span>
              <GlossaryTerm id="rule.hit-points">{t('sheet.hp')}</GlossaryTerm>
            </span>
            {vitals.temp_hp > 0 && (
              <span className="hp-temp">{t('sheet.tempValue', { value: vitals.temp_hp })}</span>
            )}
            {props.exhaustion !== undefined && props.exhaustion > 0 && (
              <span className="sheet-exhaustion">
                <GlossaryTerm id="condition.exhaustion">
                  <WordGlyph icon={TiredEyeGlyph} />
                  {t('sheet.exhaustion', { value: props.exhaustion })}
                </GlossaryTerm>
              </span>
            )}
          </div>
          {canChangeHp ? (
            // The figure and its tube are the quickest way to the pad: tap to take damage or heal.
            <UnstyledButton
              className="sheet-health-open"
              aria-haspopup="dialog"
              aria-label={t('sheet.hpOpenPad', { current, max: maxHp })}
              onClick={(event) => open('damage', event.currentTarget)}
            >
              {figure}
            </UnstyledButton>
          ) : (
            <span
              className="sheet-health-read"
              role="img"
              aria-label={t('sheet.hpRing', { current, max: maxHp })}
            >
              {figure}
            </span>
          )}
          <HealthTube current={current} max={maxHp} temp={vitals.temp_hp} tone={tone} size="head" />
        </div>
      </div>
      {editing && <EditStats {...props} />}
      {dying && !editing && (
        <section
          className="sheet-dying"
          data-state={deathState(vitals)}
          aria-labelledby="sheet-dying"
        >
          <p id="sheet-dying" className="sheet-dying-state" role="status">
            {deathWords(t, vitals)}
          </p>
          {(['death_successes', 'death_failures'] as const).map((field) => {
            const label = t(field === 'death_successes' ? 'sheet.successes' : 'sheet.failures')
            return (
              <div key={field} className="sheet-dying-row" data-kind={field}>
                <span className="sheet-dying-label">{label}</span>
                <Pips
                  max={3}
                  saves={field === 'death_successes' ? 'success' : 'failure'}
                  used={3 - vitals[field]}
                  disabled={!canEdit}
                  spendLabel={`${label}: −1`}
                  restoreLabel={`${label}: +1`}
                  countLabel={`${vitals[field]}/3`}
                  onChange={(used) => commit({ ...vitals, [field]: 3 - used })}
                />
              </div>
            )
          })}
        </section>
      )}
      {vitals.concentration && (
        <div className="sheet-concentration">
          <Focus size={20} aria-hidden="true" className="sheet-concentration-icon" />
          <p className="sheet-concentration-text">
            <span className="sheet-concentration-label">{t('cast.marker.label')}</span>
            <span className="sheet-concentration-name user-copy">{vitals.concentration}</span>
          </p>
          {canEdit && !editing && (
            <Button
              variant="subtle"
              className="sheet-concentration-end"
              leftSection={<X size={16} aria-hidden="true" />}
              aria-label={t('cast.marker.endNamed', { name: vitals.concentration })}
              ref={endButton}
              onClick={() => {
                setEnded(vitals.concentration)
                focusUndo.current = true
                commit({ ...vitals, concentration: null }, undefined, {
                  value: null,
                  undoable: true,
                })
              }}
            >
              {t('cast.marker.end')}
            </Button>
          )}
        </div>
      )}
      {ended && !vitals.concentration && canEdit && !editing && (
        <div className="sheet-undo sheet-undo-marker">
          <span className="user-copy sheet-undo-text">
            {t('cast.marker.ended', { name: ended })}
          </span>
          <Button
            variant="default"
            size="compact-md"
            className="sheet-undo-button"
            ref={undoButton}
            onClick={() => {
              commit({ ...vitals, concentration: ended }, undefined, { value: ended })
              focusEnd.current = true
              setEnded(null)
            }}
          >
            {t('sheet.undo')}
          </Button>
        </div>
      )}
      {!editing && (
        <div className="sheet-figures">
          <FeaturedStats {...props} />
          <dl className="sheet-statline">
            <div className="sheet-statcell">
              <dt>
                <GlossaryTerm id="rule.speed">{t('sheet.speed')}</GlossaryTerm>
              </dt>
              <dd>
                <StatPopover
                  label={t('panel.breakdownAria', {
                    stat: t('sheet.speed'),
                    value: shownStat(distance.format(speed.total), speedNote),
                  })}
                  title={t('sheet.speed')}
                  breakdown={speed}
                  write={distance.format}
                >
                  <span className="sheet-stat-stack">
                    <span>
                      {speedFigure} <span className="sheet-stat-unit">{speedUnit}</span>
                    </span>
                    {speedNote && <span className="sheet-stat-formula">{speedNote}</span>}
                  </span>
                </StatPopover>
              </dd>
            </div>
            <div className="sheet-statcell">
              <dt>
                <GlossaryTerm id="rule.proficiency">{t('sheet.proficiency')}</GlossaryTerm>
              </dt>
              <dd>
                <span className="sheet-stat-stack">{signed(proficiencyBonus(level))}</span>
              </dd>
            </div>
            <div className="sheet-statcell">
              <dt>
                <GlossaryTerm id="rule.passive-perception">
                  {t('sheet.passivePerception')}
                </GlossaryTerm>
              </dt>
              <dd>
                <span className="sheet-stat-stack">{passivePerception(build, level)}</span>
              </dd>
            </div>
            <div className="sheet-statcell">
              <dt>{t('wizard.level')}</dt>
              <dd>
                <span className="sheet-stat-stack">{level}</span>
              </dd>
            </div>
          </dl>
        </div>
      )}
      {editing && <EditIdentity {...props} />}
      {props.note && (
        <Text size="sm" c="dimmed" className="sheet-note">
          {props.note}
        </Text>
      )}
      {canChangeHp && (
        <div className="sheet-hp-actions btn-split" role="group" aria-label={t('sheet.hpMode')}>
          {hpActions.map(({ mode: kind, label, icon: Icon }) => (
            <UnstyledButton
              key={kind}
              className="sheet-hp-action btn btn-leather"
              data-kind={kind}
              onClick={(event) => open(kind, event.currentTarget)}
            >
              <Icon size={18} aria-hidden="true" />
              {label}
            </UnstyledButton>
          ))}
        </div>
      )}
      {undo && (
        <div className="sheet-undo" role="status">
          <span>{undo.text}</span>
          <Button
            variant="default"
            size="compact-md"
            className="sheet-undo-button"
            onClick={() => {
              // Only the HP fields go back: a slot spent since then stays spent.
              commit({
                ...vitals,
                current_hp: undo.before.current_hp,
                temp_hp: undo.before.temp_hp,
                death_successes: undo.before.death_successes,
                death_failures: undo.before.death_failures,
              })
              setUndo(null)
            }}
          >
            {t('sheet.undo')}
          </Button>
        </div>
      )}
      {canEdit && locked && (
        <p className="panel-lock" role="note">
          <CrossedSwordsGlyph size={20} aria-hidden="true" />
          {t('panel.locked')}
        </p>
      )}
      {mode && (
        <HpDialog
          initialMode={mode}
          vitals={vitals}
          max={maxHp}
          pending={pending}
          close={close}
          apply={(chosen, amount) => {
            const next =
              chosen === 'temp'
                ? { ...vitals, temp_hp: amount }
                : applyHp(vitals, maxHp, chosen, amount)
            commit(next)
            setUndo({
              before: vitals,
              text: t('sheet.hpChanged', { from: hpText(vitals), to: hpText(next) }),
            })
            close()
          }}
        />
      )}
    </section>
  )
}

function FeaturedStats({ armorClass, ac, init }: HeroProps) {
  const { t } = useTranslation()
  const initNote = (init.modified && init.formula) || t('srd.abilityShort.dex')
  return (
    <dl className="sheet-featured">
      <div className="sheet-featured-cell" data-key="ac">
        <dt>
          <GlossaryTerm id="rule.armor-class">{t('sheet.acLong')}</GlossaryTerm>
        </dt>
        <dd>
          <StatPopover
            label={[
              t('panel.breakdownAria', {
                stat: t('sheet.acLong'),
                value: shownStat(
                  String(armorClass),
                  ac.overridden ? t('panel.mod.manualShort') : ac.modified && ac.formula,
                ),
              }),
              ac.overridden ? t('sheet.manualHint') : null,
            ]
              .filter(Boolean)
              .join('. ')}
            title={t('sheet.acLong')}
            breakdown={ac}
          >
            <span className="sheet-stat-stack">
              <span className="figure-medal" data-shape="shield">
                {armorClass}
              </span>
              {ac.overridden ? (
                <span className="sheet-stat-manual" title={t('sheet.manualHint')}>
                  <Pencil size={12} aria-hidden="true" />
                  {t('panel.mod.manualShort')}
                </span>
              ) : (
                ac.modified &&
                ac.formula && <span className="sheet-stat-formula">{ac.formula}</span>
              )}
            </span>
          </StatPopover>
        </dd>
      </div>
      <div className="sheet-featured-cell" data-key="init">
        <dt>
          <GlossaryTerm id="rule.initiative">{t('sheet.initiative')}</GlossaryTerm>
        </dt>
        <dd>
          <StatPopover
            label={t('panel.breakdownAria', {
              stat: t('sheet.initiative'),
              value: shownStat(signed(init.total), initNote),
            })}
            title={t('sheet.initiative')}
            breakdown={init}
            signedBase
          >
            <span className="sheet-stat-stack">
              <span className="figure-medal" data-shape="hexagon">
                {signed(init.total)}
              </span>
              <span className="sheet-stat-formula">{initNote}</span>
            </span>
          </StatPopover>
        </dd>
      </div>
    </dl>
  )
}

function EditIdentity({ build, name, change }: HeroProps) {
  const { t } = useTranslation()
  const catalog = useClassCatalog()
  // RYT-171: species and backgrounds come from the campaign's packs; the sheet's own stay listed
  // when the campaign no longer offers them.
  const origins = useOriginCatalog()
  const originNames = useOriginNames()
  const speciesDef = speciesDefFor(origins, build.speciesKey)
  const backgroundDef = backgroundDefFor(origins, build.backgroundKey)
  const option = <T extends SpeciesDef | BackgroundDef>(list: readonly T[]) => {
    const packOf = packWhenShared(list, originNames.name, originNames.language)
    return (def: T) => ({ value: def.key, label: withPack(originNames.name(def), packOf(def)) })
  }
  const withCurrent = <T extends SpeciesDef | BackgroundDef>(list: T[], current: T | null) =>
    current && !list.includes(current) ? [...list, current] : list
  const speciesList = origins ? withCurrent(offeredSpecies(origins), speciesDef) : []
  const backgroundList = origins ? withCurrent(offeredBackgrounds(origins), backgroundDef) : []
  const nameOf = useClassDefName()
  // RYT-168: the classes the campaign offers, and the sheet's own even when no longer offered.
  const current = classDefFor(catalog, build.classKey)
  const offered = catalog ? offeredClasses(catalog) : []
  const classOptions =
    current && !offered.some((item) => item.key === current.key) ? [...offered, current] : offered
  const classSelect = current ? build.classKey : 'custom'
  const speciesSelect = speciesDef
    ? build.speciesKey
    : build.speciesKey === 'custom' || build.speciesLabel.trim()
      ? 'custom'
      : ''
  const backgroundSelect = backgroundDef
    ? build.backgroundKey
    : build.backgroundKey === 'custom' || build.backgroundLabel.trim()
      ? 'custom'
      : ''
  return (
    <fieldset className="plain-fieldset sheet-identity-edit">
      <legend>
        <Text size="sm" fw={600}>
          {t('panel.identity')}
        </Text>
      </legend>
      <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
        <TextInput
          label={t('creation.name')}
          required
          maxLength={100}
          value={name}
          error={name.trim() ? undefined : t('creation.nameRequired')}
          onChange={(event) => {
            const nextName = event.currentTarget.value
            change((draft) => ({ ...draft, name: nextName }))
          }}
        />
        <Select
          label={t('wizard.class')}
          data={[
            ...classOptions.map((item) => ({ value: item.key, label: nameOf(item) })),
            { value: 'custom', label: t('creation.customClass') },
          ]}
          value={classSelect}
          allowDeselect={false}
          // RYT-167: the classes come from the campaign's packs; none is changed before they load.
          disabled={catalog === null}
          comboboxProps={{ withinPortal: true }}
          onChange={(value) => {
            if (!value) return
            change((draft) => {
              const def = value === 'custom' ? null : classDefFor(catalog, value)
              const label = def
                ? nameOf(def)
                : classDefFor(catalog, draft.build.classKey)
                  ? ''
                  : draft.build.classLabel
              const next = chooseClass(withBackgroundFacts(draft.build, origins), value, label, def)
              // A subclass of another class does not follow the new one.
              const keepSubclass =
                !def ||
                !next.subclassKey ||
                subclassesFor(catalog, value).some((item) => item.key === next.subclassKey)
              return {
                ...draft,
                build: keepSubclass ? next : { ...next, subclassKey: '', subclass: '' },
              }
            })
          }}
        />
        {catalog === null && <ClassesState loaded={false} offered={0} />}
        {catalog !== null && classSelect === 'custom' && (
          <TextInput
            label={t('wizard.customName')}
            maxLength={60}
            value={build.classLabel}
            onChange={(event) => {
              const label = event.currentTarget.value
              change((draft) => ({
                ...draft,
                build: { ...draft.build, classKey: 'custom', classLabel: label },
              }))
            }}
          />
        )}
        <SubclassFields build={build} change={change} />
        <Select
          label={t('wizard.species')}
          data={[
            { value: '', label: t('sheet.unset') },
            ...speciesList.map(option(speciesList)),
            { value: 'custom', label: t('wizard.customSpecies') },
          ]}
          value={speciesSelect}
          allowDeselect={false}
          disabled={origins === null}
          comboboxProps={{ withinPortal: true }}
          onChange={(value) => {
            const nextKey = value ?? ''
            change((draft) => {
              const def = speciesDefFor(origins, nextKey)
              const label = def
                ? originNames.name(def)
                : nextKey === 'custom'
                  ? speciesDefFor(origins, draft.build.speciesKey)
                    ? ''
                    : draft.build.speciesLabel
                  : ''
              return {
                ...draft,
                build: chooseSpecies(draft.build, nextKey, label, def, originNames.language),
              }
            })
          }}
        />
        {speciesSelect === 'custom' && (
          <TextInput
            label={t('wizard.customSpecies')}
            maxLength={60}
            value={build.speciesLabel}
            onChange={(event) => {
              const label = event.currentTarget.value
              change((draft) => ({
                ...draft,
                build: { ...draft.build, speciesKey: 'custom', speciesLabel: label },
              }))
            }}
          />
        )}
        <Select
          label={t('wizard.background')}
          data={[
            { value: '', label: t('sheet.unset') },
            ...backgroundList.map(option(backgroundList)),
            { value: 'custom', label: t('wizard.customBackground') },
          ]}
          value={backgroundSelect}
          allowDeselect={false}
          disabled={origins === null}
          comboboxProps={{ withinPortal: true }}
          onChange={(value) => {
            const nextKey = value ?? ''
            change((draft) => {
              const def = backgroundDefFor(origins, nextKey)
              const label = def
                ? originNames.name(def)
                : nextKey === 'custom'
                  ? backgroundDefFor(origins, draft.build.backgroundKey)
                    ? ''
                    : draft.build.backgroundLabel
                  : ''
              const prevBonuses = draft.build.bonuses
              return {
                ...draft,
                build: {
                  ...chooseBackground(
                    withBackgroundFacts(draft.build, origins),
                    nextKey,
                    label,
                    def,
                    def ? originNames.feat(origins, def) : null,
                  ),
                  bonuses: prevBonuses,
                },
              }
            })
          }}
        />
        {backgroundSelect === 'custom' && (
          <TextInput
            label={t('wizard.customBackground')}
            maxLength={60}
            value={build.backgroundLabel}
            onChange={(event) => {
              const label = event.currentTarget.value
              change((draft) => ({
                ...draft,
                build: { ...draft.build, backgroundKey: 'custom', backgroundLabel: label },
              }))
            }}
          />
        )}
      </SimpleGrid>
    </fieldset>
  )
}

/** Edit mode: AC bonus/override, speed and level steppers plus the maximum HP. */
function EditStats(props: HeroProps) {
  const { t } = useTranslation()
  const { format } = useDistanceFormat()
  const { build, level, maxHp, ac } = props
  const automaticAc = ac.autoTotal ?? defaultArmorClass(build, props.equipped, level)
  return (
    <div className="sheet-edit-stats">
      <dl className="panel-stats">
        <div className="panel-stat" data-key="ac">
          <dt>
            <GlossaryTerm id="rule.armor-class">{t('sheet.acLong')}</GlossaryTerm>
          </dt>
          <dd>
            <div className="panel-ac-edit">
              <Text size="xs" c="dimmed" className="panel-ac-auto">
                {t('panel.acAutoSummary', { value: automaticAc })}
              </Text>
              {build.acOverride === null && (
                <div className="panel-ac-bonus">
                  <Text size="xs" c="dimmed" id="panel-ac-bonus-label">
                    {t('panel.acBonusLabel')}
                  </Text>
                  <Stepper
                    label={t('panel.acBonusLabel')}
                    name={t('panel.acBonusName')}
                    value={build.acBonus ?? 0}
                    min={-20}
                    max={20}
                    format={signed}
                    onChange={(value) =>
                      props.change((draft) => ({
                        ...draft,
                        build: { ...draft.build, acBonus: value },
                      }))
                    }
                  />
                </div>
              )}
              <Switch
                size="sm"
                className="panel-ac-switch"
                checked={build.acOverride !== null}
                label={t('panel.acManualToggle')}
                onChange={(event) => {
                  const on = event.currentTarget.checked
                  props.change((draft) => ({
                    ...draft,
                    build: { ...draft.build, acOverride: on ? automaticAc : null },
                  }))
                }}
              />
              {build.acOverride !== null && (
                <Stepper
                  label={t('sheet.acLong')}
                  name={t('panel.acName')}
                  value={build.acOverride}
                  min={0}
                  max={99}
                  onChange={(value) =>
                    props.change((draft) => ({
                      ...draft,
                      armorClass: value,
                      build: { ...draft.build, acOverride: value },
                    }))
                  }
                />
              )}
            </div>
          </dd>
        </div>
        <div className="panel-stat" data-key="speed">
          <dt>
            <GlossaryTerm id="rule.speed">{t('sheet.speed')}</GlossaryTerm>
          </dt>
          <dd>
            <Stepper
              label={t('sheet.speed')}
              name={t('panel.speedName')}
              // One square a press; a speed between two squares goes to the next one.
              value={build.speed / FEET_PER_SQUARE}
              min={0}
              max={200 / FEET_PER_SQUARE}
              format={(squares) => format(Math.round(squares * FEET_PER_SQUARE))}
              onChange={(squares) => {
                const up = squares > build.speed / FEET_PER_SQUARE
                const speed = FEET_PER_SQUARE * (up ? Math.floor(squares) : Math.ceil(squares))
                props.change((draft) => ({ ...draft, build: { ...draft.build, speed } }))
              }}
            />
          </dd>
        </div>
        <div className="panel-stat" data-key="level">
          <dt>{t('wizard.level')}</dt>
          <dd>
            {props.levelLocked ? (
              <LockedLevel level={level} />
            ) : (
              <Stepper
                label={t('wizard.level')}
                name={t('panel.levelName')}
                value={level}
                min={1}
                max={20}
                onChange={(value) => props.change((draft) => ({ ...draft, level: value }))}
              />
            )}
          </dd>
        </div>
      </dl>
      <HpField
        className="panel-input"
        label={t('wizard.maxHp')}
        value={maxHp}
        onChange={(value) => props.change((draft) => ({ ...draft, maxHp: value }))}
      />
    </div>
  )
}
