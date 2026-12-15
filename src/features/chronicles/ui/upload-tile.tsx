import { Button } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import type { Upload } from '../album-api'

/** A picture on its way to the album: its progress, or why it failed with Retry and Discard. */
export function UploadTile({
  upload,
  onRetry,
  onDiscard,
}: {
  upload: Upload
  onRetry: (id: string) => void
  onDiscard: (id: string) => void
}) {
  const { t } = useTranslation()
  const percent = Math.round(upload.share * 100)
  if (upload.state === 'failed')
    return (
      <li className="chr-upload is-failed" style={{ flex: '1 1 calc(var(--chr-row) * 1.3)' }}>
        <img src={upload.preview} alt="" />
        <span className="chr-upload-fail">
          <span>
            {upload.error === 'invalid'
              ? t('chronicles.album.uploadInvalid')
              : upload.error === 'quota'
                ? t('chronicles.album.uploadQuota')
                : t('chronicles.album.uploadFailed')}
          </span>
          <span className="chr-upload-actions">
            {upload.error !== 'invalid' && upload.error !== 'quota' && (
              <Button variant="default" onClick={() => onRetry(upload.id)}>
                {t('common.retry')}
              </Button>
            )}
            <Button
              variant="subtle"
              color="gray"
              aria-label={t('chronicles.album.discard', { name: upload.name })}
              onClick={() => onDiscard(upload.id)}
            >
              {t('chronicles.album.discardShort')}
            </Button>
          </span>
        </span>
      </li>
    )
  const ring = 2 * Math.PI * 16
  return (
    <li
      className="chr-upload"
      style={{ flex: '1 1 calc(var(--chr-row) * 1.3)' }}
      role="progressbar"
      aria-label={t('chronicles.album.uploading', { name: upload.name })}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <img src={upload.preview} alt="" />
      <span className="chr-upload-ring">
        <svg width="44" height="44" viewBox="0 0 40 40" aria-hidden="true">
          <circle cx="20" cy="20" r="16" className="chr-ring-track" />
          <circle
            cx="20"
            cy="20"
            r="16"
            className="chr-ring-fill"
            strokeDasharray={ring}
            strokeDashoffset={ring * (1 - upload.share)}
            transform="rotate(-90 20 20)"
          />
        </svg>
      </span>
    </li>
  )
}
