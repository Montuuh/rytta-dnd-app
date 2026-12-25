import type { ReactNode } from 'react'
import { Button } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useAuth } from '@/features/auth'
import { CharacterPortrait, useCampaignPortraits } from '@/features/inventory'
import { partyOverviewQuery } from '../api'
import { glanceFaces, type GlanceFace } from '../domain/party-glance'
import { useFaceEmblemOf } from './class-emblem'
import { conditionGlyphs } from '@/shared/ui/glyphs/conditions'
import { HealthTube } from '@/shared/ui/health-tube'
import { TargetGlyph } from '@/shared/ui/glyphs/drawings/target'
import './party-glance.css'

export type PartyGlanceVariant = 'compact' | 'standalone'

/** Faces drawn by the skeleton: the row keeps its height while the party loads. */
const skeletonFaces = 4

/**
 * RYT-255 (M5): the party at a glance on the DM's landing. Each character is one link to their
 * sheet with the portrait, a life line and marks for conditions and concentration. `compact` sits
 * inside the "Ahora" encounter card with smaller portraits; `standalone` is its own block. Both
 * show the hit points under the name.
 * Draws nothing when no character has an owner.
 */
export function PartyGlance({
  campaignId,
  variant = 'standalone',
  activeCharacterId = null,
  labelledBy,
}: {
  campaignId: string
  variant?: PartyGlanceVariant
  /** The character whose turn it is in the running fight. */
  activeCharacterId?: string | null
  /** The id of the heading that names the row; "El grupo" otherwise. */
  labelledBy?: string
}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const party = useQuery(partyOverviewQuery(state.user!.id, campaignId))
  const portraits = useCampaignPortraits(campaignId)
  const emblemOf = useFaceEmblemOf()

  if (party.isPending)
    return (
      <div className="party-glance" data-variant={variant} aria-busy="true">
        <ul className="party-glance-row" aria-hidden="true">
          {Array.from({ length: skeletonFaces }, (_, index) => (
            <li key={index} className="party-glance-item">
              <span className="party-glance-link" data-skeleton="">
                <span className="party-glance-face" />
                <span className="party-glance-bar" />
              </span>
            </li>
          ))}
        </ul>
      </div>
    )
  if (party.isError && !party.data)
    return (
      <div className="party-glance party-glance-trouble" data-variant={variant} role="alert">
        <span>{t('centre.party.error')}</span>
        <Button
          variant="default"
          onClick={() => void party.refetch()}
          className="party-glance-retry"
        >
          {t('common.retry')}
        </Button>
      </div>
    )

  const faces = glanceFaces(party.data, { activeCharacterId, t })
  if (faces.length === 0) return null
  return (
    <PartyGlanceRow
      faces={faces}
      campaignId={campaignId}
      variant={variant}
      labelledBy={labelledBy}
      label={labelledBy ? undefined : t('centre.party.title')}
      portrait={(face, size) => (
        <CharacterPortrait
          campaignId={campaignId}
          characterId={face.id}
          name={face.name}
          path={portraits.get(face.id)}
          size={size}
          emblem={emblemOf(face.classKey)}
        />
      )}
    />
  )
}

/** The row itself, from faces already worked out; the portrait is drawn by the caller. */
export function PartyGlanceRow({
  faces,
  campaignId,
  variant,
  label,
  labelledBy,
  portrait,
}: {
  faces: readonly GlanceFace[]
  campaignId: string
  variant: PartyGlanceVariant
  label?: string
  labelledBy?: string
  portrait: (face: GlanceFace, size: number) => ReactNode
}) {
  const { t } = useTranslation()
  const size = variant === 'compact' ? 40 : 48
  return (
    <div className="party-glance" data-variant={variant}>
      <ul className="party-glance-row" aria-label={label} aria-labelledby={labelledBy}>
        {faces.map((face) => (
          <li key={face.id} className="party-glance-item">
            <Link
              to={`/campaign/${campaignId}/party/${face.id}`}
              className="party-glance-link"
              aria-label={face.label}
              aria-current={face.turn ? 'true' : undefined}
              data-turn={face.turn || undefined}
            >
              <span className="party-glance-face" aria-hidden="true">
                {portrait(face, size)}
                <Marks face={face} />
              </span>
              {face.life ? (
                <HealthTube
                  className="party-glance-bar"
                  current={face.life.current}
                  max={face.life.max}
                  temp={face.life.temp}
                  tone={face.life.tone}
                  size="line"
                />
              ) : (
                <span className="party-glance-bar" data-empty="" aria-hidden="true" />
              )}
              <span className="party-glance-name user-copy" aria-hidden="true">
                {face.name}
              </span>
              {face.draft ? (
                <span className="party-glance-value" aria-hidden="true">
                  {t('centre.party.draftMark')}
                </span>
              ) : (
                face.life && (
                  <span className="party-glance-value" aria-hidden="true">
                    {face.life.current}/{face.life.max}
                  </span>
                )
              )}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Beside the face, never over it: up to two conditions at one side; at the other the spell they
 * concentrate on and how many conditions are left out. */
function Marks({ face }: { face: GlanceFace }) {
  const { t } = useTranslation()
  return (
    <>
      {face.conditions.length > 0 && (
        <span className="party-glance-marks">
          {face.conditions.map((condition) => {
            const Icon = conditionGlyphs[condition]
            return (
              <span key={condition} className="party-glance-mark" data-kind="condition">
                <Icon size={15} />
              </span>
            )
          })}
        </span>
      )}
      {(face.concentration || face.moreConditions > 0) && (
        <span className="party-glance-marks" data-side="start">
          {face.concentration && (
            <span className="party-glance-mark" data-kind="concentration">
              <TargetGlyph size={15} />
            </span>
          )}
          {face.moreConditions > 0 && (
            <span className="party-glance-mark" data-kind="more">
              {t('centre.party.moreConditions', { count: face.moreConditions })}
            </span>
          )}
        </span>
      )}
    </>
  )
}
