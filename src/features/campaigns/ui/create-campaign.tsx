import { useEffect, useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Alert, Button, Group, Radio, Switch, Text, Textarea, TextInput } from '@mantine/core'
import { useForm } from '@mantine/form'
import { useQuery } from '@tanstack/react-query'
import { Check, Eye, EyeOff, Package, X } from 'lucide-react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Modal } from '@/shared/ui/overlays'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { afterOverlayEntriesSettle, useBackToClose } from '@/shared/ui/use-back-to-close'
import { usePhone } from '@/shared/ui/use-viewport'
import { artUrl } from '@/shared/ui/art-url'
import { newRequestId } from '@/shared/lib/request-id'
import { useAuth } from '@/features/auth'
import {
  ContentChoiceFields,
  chosenContent,
  contentChoicesQuery,
  defaultChoice,
} from '@/features/campaign-content'
import { ZodError } from 'zod'
import { basicItemsCountQuery, useCampaignAction } from '../api'
import {
  campaignCovers,
  createCampaignSchema,
  MembershipError,
  type CampaignCover,
} from '../domain/campaign'
import { CampaignStartError } from '../domain/campaign-start'
import {
  presetModules,
  presetOf,
  shippedModuleKeys,
  type ModulePreset,
  type ShippedModuleKey,
} from '../domain/module-presets'
import { campaignModules, moduleGroups } from './module-catalog'
import './create-campaign.css'

const presets = ['full', 'essential', 'custom'] as const satisfies readonly ModulePreset[]
const moduleByKey = new Map(campaignModules.map((module) => [module.key as string, module]))

/** What a failed create says. Creating is one transaction, so nothing exists after any of them. */
function createFailure(error: Error) {
  if (error instanceof MembershipError && error.reason === 'campaign-limit')
    return 'action.campaign-limit' as const
  if (
    error instanceof ZodError ||
    (error instanceof CampaignStartError && error.reason === 'forbidden')
  )
    return 'start.error.createRefused' as const
  return 'start.error.createFailed' as const
}
const randomCover = (): CampaignCover =>
  campaignCovers[Math.floor(Math.random() * campaignCovers.length)]!

/**
 * Creating a campaign (RYT-246, owner choices C1 A, C2 A, C3 A, C5 C): two short steps in one
 * dialog, full screen on phones with the footer fixed at its foot. Step 1 names the campaign and
 * picks one of the eight painted covers; step 2 sets what Players will see (three presets, "Custom"
 * opens the eight switches in place), the content packs (RYT-167, one quiet line until "Change")
 * and whether the basic gear enters the storeroom. The campaign opens once it exists (C7 A).
 * Phone Back on step 2 returns to step 1; Escape and the close button leave at any step.
 */
export function CreateCampaignDialog({
  opened,
  onClose,
}: {
  opened: boolean
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  const phone = usePhone()
  const navigate = useNavigate()
  const create = useCampaignAction()
  const [step, setStep] = useState<1 | 2>(1)
  const [cover, setCover] = useState<CampaignCover>(randomCover)
  const [preset, setPreset] = useState<ModulePreset>('full')
  // Tapping A medida shows it chosen until a switch moves; then the switches name the preset they
  // add up to (all eight on reads as Mesa completa), as in Settings.
  const [customFresh, setCustomFresh] = useState(false)
  const [custom, setCustom] = useState<ReadonlySet<ShippedModuleKey>>(
    () => new Set(shippedModuleKeys),
  )
  const [basic, setBasic] = useState(true)
  const [picked, setPicked] = useState<Set<string> | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const failure = useRef<HTMLDivElement>(null)
  const basicDetailId = useId()
  const moved = useRef(false)
  // One write at a time; the same choices keep their request id until they succeed, so a second
  // tap or a retry after a lost answer never creates a second campaign.
  const busy = useRef(false)
  const requestIds = useRef(new Map<string, string>())
  const language = i18n.language.startsWith('en') ? 'en' : 'es'

  const choices = useQuery({ ...contentChoicesQuery(userId), enabled: opened && Boolean(userId) })
  const value = picked ?? (choices.data ? defaultChoice(choices.data) : new Set<string>())
  const chosen = choices.data ? chosenContent(choices.data, value) : null
  const count = useQuery({
    ...basicItemsCountQuery(userId, chosen ?? []),
    enabled: opened && step === 2 && Boolean(userId) && chosen !== null,
  })
  const noItems = count.data === 0
  const modules =
    preset === 'custom' ? shippedModuleKeys.filter((key) => custom.has(key)) : presetModules(preset)
  const shownPreset: ModulePreset = preset !== 'custom' || customFresh ? preset : presetOf(modules)

  const form = useForm({
    initialValues: { name: '', description: '' },
    validate: {
      name: (name) =>
        createCampaignSchema.shape.name.safeParse(name).success ? null : t('hub.invalidName'),
      description: (description) =>
        description.length <= 2000 ? null : t('hub.invalidDescription'),
    },
  })

  const go = (next: 1 | 2) => {
    moved.current = true
    setStep(next)
  }
  // Back on the second step returns to the first, above the dialog's own entry.
  useBackToClose(opened && step === 2, () => go(1))

  // Each step starts at its heading, so a screen reader hears where it is.
  useEffect(() => {
    if (!moved.current) return
    moved.current = false
    heading.current?.focus()
  }, [step])

  // A refused creation is named where the phone shows it, above the footer.
  useEffect(() => {
    if (!create.error) return
    // The Create button is disabled while it loads and focus falls to the page: the message takes
    // it, so a screen reader reads it and Tab leads on to Atrás and Crear campaña.
    failure.current?.scrollIntoView({ block: 'nearest' })
    failure.current?.querySelector<HTMLElement>('[role="alert"]')?.focus({ preventScroll: true })
  }, [create.error])

  const close = () => {
    if (create.isPending) return
    onClose()
  }
  const reset = () => {
    form.reset()
    setStep(1)
    setCover(randomCover())
    setPreset('full')
    setCustomFresh(false)
    setCustom(new Set(shippedModuleKeys))
    setBasic(true)
    setPicked(null)
    requestIds.current.clear()
    create.reset()
  }
  const choosePreset = (next: string) => {
    const preset_ = presets.find((key) => key === next) ?? 'full'
    // "Custom" starts from what the card before it turned on.
    if (preset_ === 'custom' && preset !== 'custom') setCustom(new Set(modules))
    setCustomFresh(preset_ === 'custom')
    setPreset(preset_)
  }
  const toggleModule = (key: ShippedModuleKey, on: boolean) => {
    const next = new Set(custom)
    if (on) next.add(key)
    else next.delete(key)
    setCustom(next)
    setCustomFresh(false)
  }

  const submit = async () => {
    if (busy.current || !chosen) return
    if (form.validate().hasErrors) {
      go(1)
      return
    }
    const input = {
      name: form.values.name,
      description: form.values.description,
      chosen,
      modules,
      cover,
      basicItems: basic && !noItems,
      language,
    } as const
    const key = JSON.stringify(input)
    let requestId = requestIds.current.get(key)
    if (!requestId) {
      requestId = newRequestId()
      requestIds.current.set(key, requestId)
    }
    busy.current = true
    try {
      const campaignId = await create.mutateAsync({ kind: 'create', ...input, requestId })
      requestIds.current.delete(key)
      // The dialog gives its history entries back first, so the campaign opens on the hub's entry
      // and Back from it returns to My campaigns.
      flushSync(onClose)
      await afterOverlayEntriesSettle()
      void navigate(`/campaign/${campaignId}`)
    } catch {
      // The mutation state carries the error; everything typed stays for another try.
    } finally {
      busy.current = false
    }
  }

  const presetHint = (key: ModulePreset) =>
    key === 'custom' && shownPreset === 'custom'
      ? t('start.preset.customCount', { shown: modules.length, total: shippedModuleKeys.length })
      : t(`start.preset.${key}Hint`)
  const basicDetail = count.isError
    ? t('start.basic.error')
    : count.data === undefined
      ? t('start.basic.detail')
      : t('start.basic.count', { count: count.data })

  return (
    <Modal
      opened={opened}
      onClose={close}
      onExitTransitionEnd={reset}
      fullScreen={phone}
      size="lg"
      title={t('start.create.title')}
      returnFocus
      closeOnEscape={!create.isPending}
      closeOnClickOutside={false}
      closeButtonProps={{
        'aria-label': t('action.cancel'),
        size: 44,
        disabled: create.isPending,
      }}
      classNames={{ body: 'create-body' }}
    >
      <form
        noValidate
        className="create-form"
        onSubmit={(event) => {
          event.preventDefault()
          if (step === 1) {
            if (!form.validate().hasErrors) go(2)
            return
          }
          void submit()
        }}
      >
        <div className="create-progress">
          <div className="create-progress-bars" aria-hidden="true">
            <span data-state="now" />
            <span data-state={step === 2 ? 'now' : undefined} />
          </div>
          <Text size="sm" c="dimmed" className="create-progress-count tabular">
            {t('start.create.progress', { current: step, total: 2 })}
          </Text>
        </div>
        <h3 className="create-heading" ref={heading} tabIndex={-1}>
          {step === 1 ? t('start.create.stepName') : t('start.create.stepTable')}
        </h3>

        {step === 1 ? (
          <div className="create-fields">
            <TextInput
              label={t('start.create.name')}
              required
              maxLength={100}
              enterKeyHint="next"
              data-autofocus
              {...form.getInputProps('name')}
            />
            <Textarea
              label={t('start.create.description')}
              maxLength={2000}
              autosize
              minRows={2}
              {...form.getInputProps('description')}
            />
            <Radio.Group
              label={t('start.create.cover')}
              description={t(`start.cover.${cover}`)}
              value={cover}
              onChange={(next) => {
                const found = campaignCovers.find((name) => name === next)
                if (found) setCover(found)
              }}
            >
              <div className="create-covers">
                {campaignCovers.map((name) => (
                  <Radio.Card
                    key={name}
                    value={name}
                    className="create-cover"
                    withBorder={false}
                    aria-label={t(`start.cover.${name}`)}
                    // One stop in the tab order; the arrow keys move between covers.
                    tabIndex={cover === name ? 0 : -1}
                  >
                    <img src={artUrl(`covers/${name}`)} alt="" decoding="async" />
                    {cover === name && (
                      <span className="create-cover-seal" aria-hidden="true">
                        <Check size={14} strokeWidth={3} />
                      </span>
                    )}
                  </Radio.Card>
                ))}
              </div>
            </Radio.Group>
          </div>
        ) : (
          <div className="create-fields">
            <Radio.Group label={t('start.players')} value={shownPreset} onChange={choosePreset}>
              <div className="create-presets">
                {presets.map((key) => (
                  <Radio.Card
                    key={key}
                    value={key}
                    className="choice-card create-preset"
                    radius="md"
                    tabIndex={shownPreset === key ? 0 : -1}
                  >
                    <Radio.Indicator aria-hidden="true" />
                    <span className="create-preset-text">
                      <span className="create-preset-label">{t(`start.preset.${key}`)}</span>
                      <span className="create-preset-hint">{presetHint(key)}</span>
                    </span>
                  </Radio.Card>
                ))}
              </div>
            </Radio.Group>
            {preset === 'custom' && (
              <div role="group" aria-label={t('start.preset.custom')} className="create-modules">
                {moduleGroups.map((group) => (
                  <div
                    key={group.key}
                    role="group"
                    aria-labelledby={`create-modules-${group.key}`}
                    className="create-module-group"
                  >
                    <h4 id={`create-modules-${group.key}`} className="create-module-group-title">
                      {t(group.label)}
                    </h4>
                    {group.modules.map((key) => {
                      const module = moduleByKey.get(key)
                      if (!module) return null
                      const { label, icon: Icon } = module
                      return (
                        <Switch
                          key={key}
                          size="lg"
                          className="create-module ink-switch"
                          labelPosition="left"
                          checked={custom.has(key)}
                          onChange={(event) => toggleModule(key, event.currentTarget.checked)}
                          onLabel={<Eye size={14} aria-hidden="true" />}
                          offLabel={<EyeOff size={14} aria-hidden="true" />}
                          label={
                            <span className="create-module-name">
                              <Icon size={18} aria-hidden="true" />
                              {t(label)}
                            </span>
                          }
                        />
                      )
                    })}
                  </div>
                ))}
              </div>
            )}

            <div className="create-content">
              {choices.isPending && (
                <div role="status">
                  <span className="visually-hidden">{t('campaignContent.choice.loading')}</span>
                  <Skeleton aria-hidden="true" className="tw:h-11 tw:w-full" />
                </div>
              )}
              {choices.isError && (
                <Alert color="red" role="alert">
                  {t('campaignContent.choice.error')}{' '}
                  <Button variant="subtle" onClick={() => void choices.refetch()}>
                    {t('common.retry')}
                  </Button>
                </Alert>
              )}
              {choices.data && (
                <ContentChoiceFields choices={choices.data} value={value} onChange={setPicked} />
              )}
            </div>

            {chosen &&
              (noItems ? (
                <Text size="sm" c="dimmed" className="create-quiet">
                  <Package size={16} aria-hidden="true" />
                  {t('start.basic.none')}
                </Text>
              ) : (
                <div className="create-basic">
                  <Switch
                    size="lg"
                    className="create-basic-switch ink-switch"
                    onLabel={<Check size={14} aria-hidden="true" />}
                    offLabel={<X size={14} aria-hidden="true" />}
                    labelPosition="left"
                    checked={basic}
                    onChange={(event) => setBasic(event.currentTarget.checked)}
                    label={t('start.basic.switch')}
                    aria-describedby={basicDetailId}
                    aria-busy={count.isFetching || undefined}
                  />
                  <Text id={basicDetailId} size="sm" c="dimmed" className="create-basic-detail">
                    {basicDetail}
                  </Text>
                  {count.isError && (
                    <Button variant="subtle" onClick={() => void count.refetch()}>
                      {t('common.retry')}
                    </Button>
                  )}
                </div>
              ))}
          </div>
        )}

        <div ref={failure} className="create-failure">
          {create.error && (
            <Alert color="red" role="alert" tabIndex={-1} className="create-failure-alert">
              {t(createFailure(create.error))}
            </Alert>
          )}
        </div>
        <div className="create-footer">
          <Group gap="sm" className="create-footer-row" wrap="nowrap">
            {step === 2 && (
              <Button
                variant="default"
                className="create-footer-back"
                disabled={create.isPending}
                onClick={() => go(1)}
              >
                {t('start.create.back')}
              </Button>
            )}
            <Button
              type="submit"
              className="create-footer-primary"
              loading={step === 2 && create.isPending}
              disabled={step === 2 && !chosen}
            >
              {step === 1 ? t('start.create.next') : t('start.create.submit')}
            </Button>
          </Group>
        </div>
      </form>
    </Modal>
  )
}
