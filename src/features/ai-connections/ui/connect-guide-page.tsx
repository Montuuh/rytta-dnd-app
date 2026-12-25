import { Button, CopyButton, Tabs, Text } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { Check, Copy } from 'lucide-react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import type { ParseKeys } from 'i18next'
import { PageHead } from '@/shared/ui/page-head'
import { ViewerButton } from '@/shared/ui/picture-window'
import { serverAddressQuery } from '../api'
import './ai-connections.css'

/** The day the steps, plans and captures below were checked in each app. */
const checkedOn = '2026-12-17'

/** A capture of the app's own screen, under `public/guides/connect`. */
const shotUrl = (name: string) => `${import.meta.env.BASE_URL}guides/connect/${name}.webp`

type Step = {
  text: ParseKeys
  shot?: { name: string; alt: ParseKeys; width: number; height: number }
}

/** RYT-237: each app's steps as checked on `checkedOn`, with a capture where it helps. */
const apps: { app: 'claude' | 'chatgpt' | 'gemini' | 'others'; steps: Step[] }[] = [
  {
    app: 'claude',
    steps: [
      {
        text: 'aiGuide.claudeStep1',
        shot: { name: 'claude-add', alt: 'aiGuide.claudeShot1', width: 350, height: 250 },
      },
      {
        text: 'aiGuide.claudeStep2',
        shot: { name: 'claude-form', alt: 'aiGuide.claudeShot2', width: 720, height: 180 },
      },
      {
        text: 'aiGuide.claudeStep3',
        shot: { name: 'rytta-consent', alt: 'aiGuide.consentShot', width: 346, height: 427 },
      },
      {
        text: 'aiGuide.claudeStep4',
        shot: { name: 'claude-use', alt: 'aiGuide.claudeShot4', width: 536, height: 262 },
      },
    ],
  },
  {
    app: 'chatgpt',
    steps: [
      {
        text: 'aiGuide.chatgptStep1',
        shot: { name: 'chatgpt-add', alt: 'aiGuide.chatgptShot1', width: 428, height: 240 },
      },
      {
        text: 'aiGuide.chatgptStep2',
        shot: { name: 'chatgpt-form', alt: 'aiGuide.chatgptShot2', width: 652, height: 829 },
      },
      { text: 'aiGuide.chatgptStep3' },
      {
        text: 'aiGuide.chatgptStep4',
        shot: { name: 'chatgpt-use', alt: 'aiGuide.chatgptShot4', width: 545, height: 490 },
      },
    ],
  },
  {
    app: 'gemini',
    steps: [
      {
        text: 'aiGuide.geminiStep1',
        shot: { name: 'gemini-connectors', alt: 'aiGuide.geminiShot1', width: 661, height: 718 },
      },
      { text: 'aiGuide.geminiStep2' },
      { text: 'aiGuide.geminiStep3' },
      { text: 'aiGuide.geminiStep4' },
    ],
  },
  {
    app: 'others',
    steps: [
      { text: 'aiGuide.othersStep1' },
      { text: 'aiGuide.othersStep2' },
      { text: 'aiGuide.othersStep3' },
    ],
  },
]

/** A capture that opens larger in the picture window. */
function Shot({ name, alt, width, height }: NonNullable<Step['shot']>) {
  const { t, i18n } = useTranslation()
  // Rytta's own screen is captured in both languages; other apps' captures are as they show.
  if (name === 'rytta-consent') name = `${name}-${i18n.language.startsWith('en') ? 'en' : 'es'}`
  const text = t(alt)
  return (
    <ViewerButton
      src={shotUrl(name)}
      title={text}
      alt={text}
      label={t('aiGuide.zoom', { alt: text })}
      className="ai-guide-shot"
      // The frame keeps the capture's width and shape even when the file does not load.
      style={{ width: `min(100%, ${width}px)`, aspectRatio: `${width} / ${height}` }}
    >
      <img src={shotUrl(name)} alt="" width={width} height={height} loading="lazy" />
    </ViewerButton>
  )
}

/**
 * RYT-237 (P9 A): how to connect an AI app to Rytta. The address with a copy button, then one tab
 * per app with which plans allow it and its steps, captures of the app where they help, and
 * Rytta's own permission screen, the same for every app.
 */
export function ConnectGuidePage() {
  const { t, i18n } = useTranslation()
  const address = useQuery(serverAddressQuery)
  const date = new Intl.DateTimeFormat(i18n.language, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(checkedOn))

  return (
    <div className="ai-guide">
      <PageHead title={t('aiGuide.title')} />
      <section className="ai-guide-address" aria-labelledby="ai-guide-address">
        <h2 id="ai-guide-address" className="ai-consent-subtitle">
          {t('aiGuide.address')}
        </h2>
        <div className="ai-guide-url-row">
          <code className="hollow ai-guide-url">{address.data ?? 'https://mcp.rytta.app'}</code>
          <CopyButton value={address.data ?? 'https://mcp.rytta.app'}>
            {({ copied, copy }) => (
              <Button
                variant={copied ? 'light' : 'filled'}
                leftSection={
                  copied ? (
                    <Check size={16} aria-hidden="true" />
                  ) : (
                    <Copy size={16} aria-hidden="true" />
                  )
                }
                onClick={copy}
                aria-live="polite"
              >
                {copied ? t('aiGuide.copied') : t('aiGuide.copy')}
              </Button>
            )}
          </CopyButton>
        </div>
      </section>

      <section className="ai-guide-after" aria-labelledby="ai-guide-before">
        <h2 id="ai-guide-before" className="ai-consent-subtitle">
          {t('aiGuide.beforeTitle')}
        </h2>
        <ul className="ai-consent-can">
          <li>{t('aiGuide.beforeDm')}</li>
          <li>{t('aiGuide.beforePlayer')}</li>
        </ul>
      </section>

      <Tabs defaultValue="claude" className="ai-guide-tabs">
        <Tabs.List>
          {apps.map(({ app }) => (
            <Tabs.Tab key={app} value={app}>
              {t(`aiGuide.${app}`)}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        {apps.map(({ app, steps }) => (
          <Tabs.Panel key={app} value={app} className="ai-guide-panel">
            <p className="ai-guide-plan">{t(`aiGuide.${app}Plan`)}</p>
            <ol className="ai-guide-steps">
              {steps.map((step) => (
                <li key={step.text}>
                  <p>{t(step.text)}</p>
                  {step.shot && <Shot {...step.shot} />}
                </li>
              ))}
            </ol>
          </Tabs.Panel>
        ))}
      </Tabs>

      <section className="ai-guide-after" aria-labelledby="ai-guide-consent">
        <h2 id="ai-guide-consent" className="ai-consent-subtitle">
          {t('aiGuide.consentTitle')}
        </h2>
        <p className="ai-guide-text">{t('aiGuide.consentBody')}</p>
      </section>
      <Text className="ai-consent-help">{t('aiGuide.checked', { date })}</Text>

      <section className="ai-guide-after" aria-labelledby="ai-guide-after">
        <h2 id="ai-guide-after" className="ai-consent-subtitle">
          {t('aiGuide.afterTitle')}
        </h2>
        <ul className="ai-consent-can">
          <li>{t('aiGuide.afterApprove')}</li>
        </ul>
        <Link to="/settings" className="ai-connect-link">
          {t('aiGuide.manage')}
        </Link>
      </section>
    </div>
  )
}
