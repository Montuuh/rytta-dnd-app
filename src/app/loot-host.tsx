import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useSearchParams } from 'react-router'
import { useAuth } from '@/features/auth'
import { CartDrawer, goldIn, isEmpty, unitsOf, useCart } from '@/features/loot'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { LootContext, type LootAsk, type LootTools } from '@/shared/ui/loot-context'
import { openerOf } from '@/shared/ui/opener'
import { PartBoundary } from '@/shared/ui/part-boundary'

const CartContext = createContext<ComponentProps<typeof CartDrawer> | null>(null)

/**
 * RYT-273: the loot cart, over every page of the campaign. Whoever hands something out asks for it
 * through `LootContext`, and the campaign search and the links through `?do=loot`. `campaignId` is null
 * unless the reader is the DM.
 */
export function LootHost({
  campaignId,
  children,
}: {
  campaignId: string | null
  children: ReactNode
}) {
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  const { cart } = useCart(userId, campaignId ?? '')
  const [params, setParams] = useSearchParams()
  const [ask, setAsk] = useState<LootAsk | null>(null)
  const { pathname } = useLocation()
  const [page, setPage] = useState(pathname)
  const [delivered, setDelivered] = useState(0)
  const due = campaignId !== null && params.get('do') === 'loot'
  // A link followed from it leads to its page, not to a page under it.
  if (page !== pathname) {
    setPage(pathname)
    if (ask !== null) setAsk(null)
  }
  // Set while rendering (not in an effect): it opens on the same paint as the link.
  if (due && ask === null) setAsk({})
  if (campaignId === null && ask !== null) setAsk(null)
  useEffect(() => {
    if (!due) return
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.delete('do')
        return next
      },
      { replace: true },
    )
  }, [due, setParams])
  // The drawer unmounts as it closes, so it cannot give focus back: the host does, to what opened it,
  // or to the page when that is gone.
  const opener = useRef<HTMLElement | null>(null)
  const opened = ask !== null
  const open = useCallback(
    (next: LootAsk = {}, from: HTMLElement | null = openerOf()) => {
      // Asked again from something over the cart: what opened it first is still where to go back.
      if (!opened) opener.current = from
      setAsk({ ...next })
    },
    [opened],
  )
  const [units, gold] = isEmpty(cart) ? [0, 0] : [unitsOf(cart), goldIn(cart)]
  const tools = useMemo<LootTools | null>(
    () =>
      campaignId
        ? { open, opened, delivered, waiting: units > 0 || gold > 0 ? { units, gold } : null }
        : null,
    [campaignId, open, opened, delivered, units, gold],
  )
  const close = () => {
    const back = opener.current
    opener.current = null
    setAsk(null)
    // A control that left the page (a paid promise's row) hands focus to its list's own rule.
    focusWhenReady(
      () => (back ? (back.isConnected ? back : null) : document.getElementById('main-content')),
      { preventScroll: true },
    )
  }
  const cartOpen =
    campaignId && ask
      ? {
          campaignId,
          ask,
          onDelivered: () => setDelivered((before) => before + 1),
          onClose: close,
        }
      : null
  return (
    <LootContext.Provider value={tools}>
      <CartContext.Provider value={cartOpen}>{children}</CartContext.Provider>
    </LootContext.Provider>
  )
}

/**
 * The cart itself, once it is asked for. It stands in the campaign's innermost layer (router.tsx), where
 * the reward sheet, the Forge and the pictures of the packs reach it as they reach any page.
 */
export function LootCart() {
  const { t } = useTranslation()
  const open = useContext(CartContext)
  return (
    open && (
      <PartBoundary look="sheet" name={t('loot.open')} onClose={open.onClose}>
        <Suspense fallback={null}>
          <CartDrawer {...open} />
        </Suspense>
      </PartBoundary>
    )
  )
}
