import { useState } from 'react'
import { SegmentedControl, Stack, Switch, Text, UnstyledButton } from '@mantine/core'
import { ChevronRight, Eye, EyeOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { useCampaignAction } from '../api'
import { useCampaign } from '../campaign-context'
import { presetModules, presetOf, type ModulePreset } from '../domain/module-presets'
import { useCampaignView } from '../view-context'
import { campaignModules, implementedModuleKeys, moduleGroups } from './module-catalog'

const presets = ['full', 'essential', 'custom'] as const satisfies readonly ModulePreset[]

/**
 * RYT-246 (C4 A): Settings › Módulos activos. How many modules Players see, the three presets of
 * the create screen on top (Mesa completa and Esencial save that set; A medida changes nothing by
 * itself), the eight switches grouped by the moment a table uses them, and a quiet row that opens
 * the Player view. The segment always names what the switches add up to: turning all eight on
 * reads as Mesa completa. Saving and its failure go through the panel's shared campaign action.
 */
export function ModulesPanel({ action }: { action: ReturnType<typeof useCampaignAction> }) {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const { requestPlayerPreview } = useCampaignView()
  const modules = campaign.player_modules ?? ['party']
  const enabledModules = new Set(modules)
  // Tapping A medida over a preset's set shows A medida until a switch moves.
  const [customPicked, setCustomPicked] = useState(false)
  const preset: ModulePreset = customPicked ? 'custom' : presetOf(modules)
  const save = (next: string[]) =>
    action.mutate({ kind: 'modules', campaignId: campaign.id, modules: next })
  const byKey = new Map(campaignModules.map((module) => [module.key as string, module]))

  return (
    <section aria-labelledby="dm-modules-title" className="dm-settings-panel">
      <Stack>
        <h2 id="dm-modules-title" className="dm-subheading dm-panel-title">
          {t('dm.panelModules')}
        </h2>
        <Text size="sm" c="dimmed" className="tabular">
          {t('start.modules.seen', {
            shown: modules.filter((key) => implementedModuleKeys.has(key)).length,
            total: campaignModules.length,
          })}
        </Text>
        <SegmentedControl
          fullWidth
          className="ink-seg module-presets"
          aria-label={t('start.prep.modules')}
          value={preset}
          readOnly={action.isPending}
          onChange={(value) => {
            if (action.isPending) return
            const next = value as ModulePreset
            if (next === 'custom') return setCustomPicked(true)
            setCustomPicked(false)
            if (presetOf(modules) !== next) save(presetModules(next))
          }}
          data={presets.map((key) => ({ value: key, label: t(`start.preset.${key}`) }))}
        />
        {moduleGroups.map((group) => (
          <div key={group.key} className="module-group">
            <h3 id={`dm-modules-${group.key}`} className="module-group-title">
              {t(group.label)}
            </h3>
            <ul className="module-switch-list" aria-labelledby={`dm-modules-${group.key}`}>
              {group.modules.map((key) => {
                const module = byKey.get(key)
                if (!module) return null
                const { label, icon: Icon } = module
                const active = enabledModules.has(key)
                return (
                  <li key={key} className="module-switch-row" data-active={active || undefined}>
                    <Icon size={20} className="feature-icon" aria-hidden="true" />
                    <span className="module-switch-name">{t(label)}</span>
                    <Switch
                      size="lg"
                      className="ink-switch"
                      checked={active}
                      aria-disabled={action.isPending || undefined}
                      aria-label={t('dm.moduleSwitch', { module: t(label) })}
                      onLabel={<Eye size={14} aria-hidden="true" />}
                      offLabel={<EyeOff size={14} aria-hidden="true" />}
                      onChange={() => {
                        if (action.isPending) return
                        const next = new Set(enabledModules)
                        if (active) next.delete(key)
                        else next.add(key)
                        setCustomPicked(false)
                        save([...next])
                      }}
                    />
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
        {requestPlayerPreview && (
          <UnstyledButton className="module-preview-row" onClick={requestPlayerPreview}>
            <Eye size={20} className="feature-icon" aria-hidden="true" />
            <span className="module-preview-label">{t('start.preview')}</span>
            <ChevronRight size={18} aria-hidden="true" className="module-preview-chevron" />
          </UnstyledButton>
        )}
      </Stack>
    </section>
  )
}
