import type { ReactNode } from 'react'
import { Skeleton } from './kit/skeleton'
import type { BootShape } from '@/shared/lib/boot-shape'

/**
 * The gaps of My campaigns' cards while the list is on its way: always two, whatever the account
 * has, so they tell nothing about it.
 */
export function CampaignGaps() {
  return (
    <div className="page-shape-cards" aria-hidden="true">
      {[0, 1].map((gap) => (
        <div key={gap} className="page-shape-card">
          <svg className="page-shape-cover" viewBox="0 0 320 160" preserveAspectRatio="none">
            <path d="M0 122l60-50 40 28 52-60 60 64 34-25 74 58v23H0z" />
            <path d="M0 142q90-27 170-6t150-10v34H0z" />
          </svg>
          <div className="page-shape-card-body">
            <Skeleton className="page-shape-line is-name" />
            <Skeleton className="page-shape-line is-role" />
            <Skeleton className="page-shape-line is-visit" />
            <Skeleton className="page-shape-open" />
          </div>
        </div>
      ))}
    </div>
  )
}

/** A page of a campaign before its part is here: a title and plain blocks. */
export function PageBlocks() {
  return (
    <div className="page-shape" data-shape="blocks" aria-hidden="true">
      <Skeleton className="page-shape-heading" />
      <Skeleton className="page-shape-block is-row" />
      <Skeleton className="page-shape-block" />
      <Skeleton className="page-shape-block" />
    </div>
  )
}

/**
 * The page's shape while the app opens, the same before and after React: index.html carries it as
 * static markup made from this component (src/app/boot-frames.ts), so it has no hooks and
 * its styles come with the loading screen. With `children` they take the place of the shape.
 */
export function PageFrame({
  shape,
  title,
  emblem,
  status,
  children,
}: {
  shape: Exclude<BootShape, 'compass'>
  /** My campaigns' title, in the reader's language. */
  title: ReactNode
  emblem: string
  status?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className={`app-layout ${shape === 'campaign' ? 'campaign-layout' : 'account-layout'}`}>
      <div className="workspace">
        <div className="app-header" aria-hidden="true">
          <div className="topbar">
            <div className="brand-bar">
              <img
                className="brand-emblem"
                src={emblem}
                alt=""
                width={40}
                height={40}
                draggable={false}
              />
              <div className="brand-copy">
                <span className="brand-title">RYTTA</span>
              </div>
            </div>
            <div className="header-actions">
              <span className="page-frame-account" />
            </div>
          </div>
        </div>
        <main>
          {status}
          {children ??
            (shape === 'campaign' ? (
              <PageBlocks />
            ) : shape === 'hub' ? (
              <div className="page-shape" data-shape="hub" aria-hidden="true">
                <div className="page-head">
                  <div className="page-head-main">
                    <p className="page-shape-title">{title}</p>
                  </div>
                  <div className="page-head-actions">
                    <Skeleton className="page-shape-create" />
                  </div>
                </div>
                <Skeleton className="page-shape-row" />
                <CampaignGaps />
              </div>
            ) : null)}
        </main>
      </div>
    </div>
  )
}
