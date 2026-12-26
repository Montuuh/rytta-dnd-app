import { Badge, Text, Title } from '@mantine/core'
import { Check, Grid3x3, Languages, LoaderCircle, Moon, Sun, type LucideIcon } from 'lucide-react'
import { Suspense, useEffect, useId, useRef, type CSSProperties, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useLanguageSwitch } from '@/shared/i18n/use-language-switch'
import { config } from '@/shared/lib/config'
import {
  defaultDistanceUnit,
  setDistanceUnit,
  useStoredDistanceUnit,
  type DistanceUnit,
} from '@/shared/lib/distance'
import {
  defaultWeightUnit,
  setWeightUnit,
  useStoredWeightUnit,
  type WeightUnit,
} from '@/shared/lib/weight'
import { AccountSection, UsernameSettings, useAuth } from '@/features/auth'
import { campaignsQuery } from '@/features/campaigns'
import { NoticesSettings, usePushSettings, type NoticeSwitch } from '@/features/push'
import { LegalLinks } from './legal-page'
import { AxeGlyph } from '@/shared/ui/glyphs/drawings/axe'
import { BowGlyph } from '@/shared/ui/glyphs/drawings/bow'
import { CometGlyph } from '@/shared/ui/glyphs/drawings/comet'
import { CompassGlyph } from '@/shared/ui/glyphs/drawings/compass'
import { CrossedSwordsGlyph } from '@/shared/ui/glyphs/drawings/crossed-swords'
import { DominoMaskGlyph } from '@/shared/ui/glyphs/drawings/domino-mask'
import { DruidLeafGlyph } from '@/shared/ui/glyphs/drawings/druid-leaf'
import { FistGlyph } from '@/shared/ui/glyphs/drawings/fist'
import { LyreGlyph } from '@/shared/ui/glyphs/drawings/lyre'
import { PatronEyeGlyph } from '@/shared/ui/glyphs/drawings/patron-eye'
import { PrayerGlyph } from '@/shared/ui/glyphs/drawings/prayer'
import { QuillGlyph } from '@/shared/ui/glyphs/drawings/quill'
import { TemplarShieldGlyph } from '@/shared/ui/glyphs/drawings/templar-shield'
import { WandGlyph } from '@/shared/ui/glyphs/drawings/wand'
import '@/shared/ui/rows.css'
import './settings-panel.css'

// RYT-233: the AI connections load with Settings' own drawer, not with the app shell.
const AiConnectionsSection = lazyPart(() =>
  import('@/features/ai-connections').then((module) => ({
    default: module.AiConnectionsSection,
  })),
)
import {
  classThemes,
  setClassTheme,
  themesOfScheme,
  useClassTheme,
  type ClassThemeId,
} from '@/shared/theme'
import { lazyPart } from '@/shared/lib/failed-parts'
import { PartBoundary } from '@/shared/ui/part-boundary'

const glyphs: Record<ClassThemeId, LucideIcon> = {
  default: CompassGlyph,
  barbarian: AxeGlyph,
  bard: LyreGlyph,
  cleric: PrayerGlyph,
  druid: DruidLeafGlyph,
  fighter: CrossedSwordsGlyph,
  monk: FistGlyph,
  paladin: TemplarShieldGlyph,
  ranger: BowGlyph,
  rogue: DominoMaskGlyph,
  sorcerer: CometGlyph,
  warlock: PatronEyeGlyph,
  wizard: WandGlyph,
  parchment: QuillGlyph,
}

/** One settings group: a heading with one line of help, then its controls. */
function Section({
  title,
  help,
  children,
}: {
  title: string
  help?: string
  children: (ids: { labelledBy: string; describedBy?: string }) => ReactNode
}) {
  const id = useId()
  return (
    <section className="settings-section" aria-labelledby={`${id}-title`}>
      <div className="settings-section-head">
        <Title order={3} id={`${id}-title`} className="settings-section-title">
          {title}
        </Title>
        {help && (
          <Text id={`${id}-help`} className="settings-section-help">
            {help}
          </Text>
        )}
      </div>
      {children({ labelledBy: `${id}-title`, describedBy: help ? `${id}-help` : undefined })}
    </section>
  )
}

/** A native radio wrapped in a card: arrow keys, Tab and screen readers work as usual. */
function ChoiceCard({
  name,
  value,
  checked,
  onSelect,
  onReselect,
  label,
  hint,
  lang,
  className,
  style,
  tile,
  children,
}: {
  name: string
  value: string
  checked: boolean
  onSelect: () => void
  /** Chosen again while already checked (a pending change can be taken back). */
  onReselect?: () => void
  label: string
  hint?: string
  lang?: string
  className: string
  style?: CSSProperties
  /** The theme the tile is painted in. */
  tile?: ClassThemeId
  children?: ReactNode
}) {
  const id = useId()
  return (
    <label
      className={`choice-card ${className}`}
      data-checked={checked || undefined}
      data-theme-tile={tile}
      style={style}
    >
      <input
        type="radio"
        className="choice-input"
        name={name}
        value={value}
        checked={checked}
        onChange={onSelect}
        onClick={checked ? onReselect : undefined}
        aria-labelledby={`${id}-label`}
        aria-describedby={hint ? `${id}-hint` : undefined}
      />
      {children}
      <span className="choice-copy">
        <span id={`${id}-label`} className="choice-label" lang={lang}>
          {label}
        </span>
        {hint && (
          <span id={`${id}-hint`} className="choice-hint">
            {hint}
          </span>
        )}
      </span>
      <span className="choice-check" aria-hidden="true">
        <Check size={14} strokeWidth={3} />
      </span>
    </label>
  )
}

/** Paints a theme's own tokens into custom properties, so each tile previews its real look. Its metal comes
 * with `data-theme-tile` (src/app/class-themes.css). */
function previewStyle(id: ClassThemeId): CSSProperties {
  const tokens = classThemes[id].tokens
  return {
    '--pv-bg': tokens.bg,
    '--pv-border': tokens.border,
    '--pv-text': tokens.text,
  } as CSSProperties
}

const schemeGroups = [
  { scheme: 'dark', icon: Moon, title: 'settings.darkThemes', hint: 'settings.darkHint' },
  { scheme: 'light', icon: Sun, title: 'settings.lightThemes', hint: 'settings.lightHint' },
] as const

/**
 * RYT-069: one radio group for the whole look. Each theme owns its scheme, so a dark and a light
 * subgroup replace the old appearance switch. Each tile is a small swatch of its theme: the
 * theme's background, its metal with the class glyph and its text color.
 */
function ThemePicker({ labelledBy, describedBy }: { labelledBy: string; describedBy?: string }) {
  const { t } = useTranslation()
  const current = useClassTheme()
  const id = useId()
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      className="theme-picker"
    >
      {schemeGroups.map(({ scheme, icon: Icon, title, hint }) => (
        <div
          key={scheme}
          role="group"
          aria-labelledby={`${id}-${scheme}`}
          aria-describedby={`${id}-${scheme}-hint`}
          className="theme-group"
        >
          <div className="theme-group-head">
            <Icon size={16} strokeWidth={1.8} aria-hidden="true" className="theme-group-icon" />
            <Title order={4} id={`${id}-${scheme}`} className="theme-group-title">
              {t(title)}
            </Title>
            <Text component="span" id={`${id}-${scheme}-hint`} className="theme-group-hint">
              {t(hint)}
            </Text>
          </div>
          <div className="theme-gallery">
            {themesOfScheme(scheme).map((themeId) => {
              const Glyph = glyphs[themeId]
              return (
                <ChoiceCard
                  key={themeId}
                  name="theme"
                  value={themeId}
                  checked={current === themeId}
                  onSelect={() => setClassTheme(themeId)}
                  label={t(`theme.${themeId}`)}
                  hint={t(`theme.${themeId}.tagline`)}
                  className="theme-card"
                  style={previewStyle(themeId)}
                  tile={themeId}
                >
                  <span className="theme-seal" aria-hidden="true">
                    <Glyph size={26} />
                  </span>
                </ChoiceCard>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

function LanguagePicker({ labelledBy, describedBy }: { labelledBy: string; describedBy?: string }) {
  const { t, i18n } = useTranslation()
  const { pending, failed, choose } = useLanguageSwitch()
  const group = useRef<HTMLDivElement>(null)
  // Set when a keyboard retry was asked; the effect below acts once the alert is really gone.
  const retryFromKeyboard = useRef(false)
  useEffect(() => {
    if (failed !== null || !retryFromKeyboard.current) return
    retryFromKeyboard.current = false
    // A retry that worked removed the button that had focus: continue on the chosen language.
    group.current?.querySelector<HTMLInputElement>('input:checked')?.focus()
  }, [failed])
  const current = i18n.resolvedLanguage === 'en' ? 'en' : 'es'
  const options = [
    { value: 'es', label: 'Español' },
    { value: 'en', label: 'English' },
  ] as const
  return (
    <>
      <div
        ref={group}
        role="radiogroup"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        aria-busy={pending !== null || undefined}
        className="rows language-picker"
      >
        {options.map(({ value, label }) => (
          <ChoiceCard
            key={value}
            name="language"
            value={value}
            checked={current === value}
            onSelect={() => void choose(value)}
            onReselect={() => void choose(value)}
            label={label}
            lang={value}
            className="rows-line language-card"
          >
            <span className="language-monogram" aria-hidden="true">
              {pending === value ? (
                <LoaderCircle size={18} className="language-spin" />
              ) : (
                value.toUpperCase()
              )}
            </span>
          </ChoiceCard>
        ))}
      </div>
      {pending !== null && failed === null && (
        <p className="language-status" role="status">
          {t('settings.languageLoading')}
        </p>
      )}
      {failed !== null && (
        <p className="language-status is-error" role="alert">
          {t('settings.languageError')}{' '}
          <button
            type="button"
            className="btn btn-leather language-retry"
            aria-disabled={pending !== null || undefined}
            onClick={(event) => {
              if (pending !== null) return
              retryFromKeyboard.current = document.activeElement === event.currentTarget
              void choose(failed)
            }}
          >
            {pending !== null ? t('settings.languageLoading') : t('common.retry')}
          </button>
        </p>
      )}
    </>
  )
}

/**
 * RYT-104/262: a unit, per account. "By language" forgets the choice, so the unit follows the
 * interface language again; it carries the language glyph and the unit it gives today is its hint.
 */
function UnitPicker<Unit extends string>({
  name,
  stored,
  options,
  onChoose,
  labelledBy,
  describedBy,
}: {
  name: string
  stored: Unit | null
  options: { value: Unit | null; label: string; hint: string; mark: ReactNode }[]
  onChoose: (unit: Unit | null) => void
  labelledBy: string
  describedBy?: string
}) {
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      className="rows language-picker"
    >
      {options.map(({ value, label, hint, mark }) => (
        <ChoiceCard
          key={value ?? 'auto'}
          name={name}
          value={value ?? 'auto'}
          checked={stored === value}
          onSelect={() => onChoose(value)}
          label={label}
          hint={hint}
          className="rows-line language-card"
        >
          <span className="language-monogram" aria-hidden="true">
            {mark}
          </span>
        </ChoiceCard>
      ))}
    </div>
  )
}

const byLanguage = <Languages size={20} strokeWidth={1.8} />

function WeightPicker(ids: { labelledBy: string; describedBy?: string }) {
  const { t, i18n } = useTranslation()
  return (
    <UnitPicker<WeightUnit>
      {...ids}
      name="weight-unit"
      stored={useStoredWeightUnit()}
      onChoose={setWeightUnit}
      options={[
        {
          value: null,
          label: t('settings.weightAuto'),
          hint: t('settings.weightAutoHint', { unit: defaultWeightUnit(i18n.language) }),
          mark: byLanguage,
        },
        {
          value: 'kg',
          label: t('settings.weightKg'),
          hint: t('settings.weightKgHint'),
          mark: 'kg',
        },
        {
          value: 'lb',
          label: t('settings.weightLb'),
          hint: t('settings.weightLbHint'),
          mark: 'lb',
        },
      ]}
    />
  )
}

function DistancePicker(ids: { labelledBy: string; describedBy?: string }) {
  const { t, i18n } = useTranslation()
  return (
    <UnitPicker<DistanceUnit>
      {...ids}
      name="distance-unit"
      stored={useStoredDistanceUnit()}
      onChoose={setDistanceUnit}
      options={[
        {
          value: null,
          label: t('settings.distanceAuto'),
          hint: t('settings.distanceAutoHint', {
            unit: t(`distance.unit.${defaultDistanceUnit(i18n.language)}`),
          }),
          mark: byLanguage,
        },
        {
          value: 'm',
          label: t('settings.distanceM'),
          hint: t('settings.distanceMHint'),
          mark: 'm',
        },
        {
          value: 'ft',
          label: t('settings.distanceFt'),
          hint: t('settings.distanceFtHint'),
          mark: 'ft',
        },
        {
          value: 'sq',
          label: t('settings.distanceSq'),
          hint: t('settings.distanceSqHint'),
          mark: <Grid3x3 size={20} strokeWidth={1.8} />,
        },
      ]}
    />
  )
}

/** RYT-264 (A6): the notices of this device. Closed, there is no section and nothing is asked. */
function NoticesSection({
  userId,
  focus,
  onDialogChange,
}: {
  userId: string
  focus: NoticeSwitch | null
  onDialogChange?: (opened: boolean) => void
}) {
  const open = usePushSettings().state.at !== 'hidden'
  const campaigns = useQuery({ ...campaignsQuery(userId), enabled: open }).data
  return (
    <NoticesSettings
      directs={campaigns?.some(({ role }) => role === 'dm') ?? false}
      focus={focus}
      onDialogChange={onDialogChange}
      frame={(title, content) => <Section title={title}>{() => content}</Section>}
    />
  )
}

/**
 * RYT-069: the settings content, shown in the right-hand Settings drawer (app/layout.tsx).
 * The signed-in account's username (RYT-078) comes first, then language and the theme tiles.
 */
export function SettingsPanel({
  onLeave,
  onDialogChange,
  notice = null,
}: {
  onLeave?: () => void
  onDialogChange?: (opened: boolean) => void
  /** RYT-264: opened to change this notice. */
  notice?: NoticeSwitch | null
} = {}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const demo = config.VITE_DATA_MODE === 'demo'
  return (
    <div className="settings-panel">
      {state.user && (
        <Section title={t('username.section')} help={t('username.sectionHelp')}>
          {() => <UsernameSettings />}
        </Section>
      )}
      <Section title={t('preferences.language')} help={t('settings.languageHelp')}>
        {(ids) => <LanguagePicker {...ids} />}
      </Section>
      <Section title={t('settings.theme')} help={t('settings.themeHelp')}>
        {(ids) => <ThemePicker {...ids} />}
      </Section>
      {state.user && !demo && (
        <NoticesSection userId={state.user.id} focus={notice} onDialogChange={onDialogChange} />
      )}
      <Section title={t('settings.weight')} help={t('settings.weightHelp')}>
        {(ids) => <WeightPicker {...ids} />}
      </Section>
      <Section title={t('settings.distance')} help={t('settings.distanceHelp')}>
        {(ids) => <DistancePicker {...ids} />}
      </Section>
      <Text className="settings-saved">{t('preferences.saved')}</Text>
      {state.user && !demo && (
        <Section title={t('aiConnections.section')} help={t('aiConnections.sectionHelp')}>
          {() => (
            <PartBoundary look="line">
              <Suspense
                fallback={<Text className="settings-section-help">{t('common.loading')}</Text>}
              >
                <AiConnectionsSection onNavigate={onLeave} onDialogChange={onDialogChange} />
              </Suspense>
            </PartBoundary>
          )}
        </Section>
      )}
      {state.user ? (
        <Section title={t('account.title')} help={t('account.help')}>
          {() => (
            <>
              <AccountSection onNavigate={onLeave} onDialogChange={onDialogChange} />
              <LegalLinks className="settings-legal" />
            </>
          )}
        </Section>
      ) : (
        <Section title={t('legal.links')} help={t('legal.linksHelp')}>
          {() => <LegalLinks className="settings-legal" />}
        </Section>
      )}
      {/* Demo data must stay explicit; a live installation shows no setup internals. */}
      {demo && (
        <Section title={t('settings.about')}>
          {() => (
            <div className="settings-about">
              <Badge variant="light" w="fit-content">
                {t('settings.demo')}
              </Badge>
              <Text>{t('settings.demoDescription')}</Text>
            </div>
          )}
        </Section>
      )}
    </div>
  )
}
