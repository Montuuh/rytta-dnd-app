import { Button, CopyButton, Tabs, Text } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { Check, Copy } from 'lucide-react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { PageHead } from '@/shared/ui/page-head'
import { serverAddressQuery } from '../api'
import './ai-connections.css'

/** The day the steps and plans below were checked on each app's own help pages. */
const checkedOn = '2026-12-17'

const apps = ['claude', 'chatgpt', 'others'] as const

/**
 * RYT-237 (P9 A): how to connect an AI app to Rytta. The address with a copy button, then one tab
 * per app with its steps and which plans allow it, as checked on `checkedOn`.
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
          <code className="ai-guide-url">{address.data ?? 'https://mcp.rytta.app'}</code>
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
        <Tabs.List grow>
          {apps.map((app) => (
            <Tabs.Tab key={app} value={app}>
              {t(`aiGuide.${app}`)}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        {apps.map((app) => (
          <Tabs.Panel key={app} value={app} className="ai-guide-panel">
            <ol className="ai-guide-steps">
              <li>{t(`aiGuide.${app}Step1`)}</li>
              <li>{t(`aiGuide.${app}Step2`)}</li>
              <li>{t(`aiGuide.${app}Step3`)}</li>
            </ol>
            <p className="ai-guide-plan">{t(`aiGuide.${app}Plan`)}</p>
          </Tabs.Panel>
        ))}
      </Tabs>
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
