import { Title } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, Star } from 'lucide-react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { adminFavouritesQuery, useAdminStatus } from '../api'
import '@/shared/ui/rows.css'
import './admin.css'

/** RYT-153: a super admin's favourite campaigns, apart from their own, in My campaigns. */
export function SupervisedCampaigns() {
  const { t } = useTranslation()
  const { state } = useAuth()
  const status = useAdminStatus()
  const favourites = useQuery({
    ...adminFavouritesQuery(state.user?.id ?? ''),
    enabled: status.data?.super_admin === true,
  })
  if (!status.data?.super_admin || !favourites.data?.length) return null
  return (
    <section aria-labelledby="supervised-heading" className="admin-supervised">
      <Title order={2} id="supervised-heading" size="h3" mb={6}>
        {t('superAdmin.supervised.title')}
      </Title>
      <ul className="rows">
        {favourites.data.map((campaign) => (
          <li key={campaign.id} className="rows-line">
            <Link to={`/admin?tab=campaigns&campaign=${campaign.id}`} className="rows-press">
              <span className="rows-face" aria-hidden="true">
                <Star size={18} fill="currentColor" />
              </span>
              <span className="rows-words">
                <span className="rows-name user-copy">{campaign.name}</span>
                <span className="rows-note">
                  {campaign.access_expires_at
                    ? t('superAdmin.campaigns.inside')
                    : t('superAdmin.supervised.members', { count: campaign.members })}
                </span>
              </span>
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
