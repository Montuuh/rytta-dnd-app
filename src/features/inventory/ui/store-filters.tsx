import { Button, SegmentedControl, Stack, Switch } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { Drawer, Modal } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { rarities } from '../domain/item'
import { filterCount, noFilter, type StoreFilter, type StorePrice } from '../domain/store-order'
import './store-filters.css'

/**
 * RYT-206: the storeroom's Filters sheet narrows by rarity, templates and price. The category has
 * its own tabs and the order its own button, so neither is a filter. Every choice applies at once;
 * the filled action closes the sheet on the number of items left.
 */
export function StoreFilters({
  rarityCounts,
  filter,
  shown,
  onChange,
  onClose,
}: {
  rarityCounts: ReadonlyMap<string, number>
  filter: StoreFilter
  /** Items the current category, search and filters leave. */
  shown: number
  onChange: (filter: StoreFilter) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const phone = usePhone()
  const set = (change: Partial<StoreFilter>) => onChange({ ...filter, ...change })
  const body = (
    <Stack gap="lg">
      <div role="group" aria-labelledby="store-filter-rarity">
        <p className="store-filter-label" id="store-filter-rarity">
          {t('inventory.forge.rarity')}
        </p>
        <div className="store-filter-options">
          {rarities
            .filter((rarity) => rarityCounts.has(rarity) || filter.rarities.includes(rarity))
            .map((rarity) => {
              const on = filter.rarities.includes(rarity)
              return (
                <button
                  type="button"
                  key={rarity}
                  className={`store-filter-option rarity-${rarity}`}
                  aria-pressed={on}
                  onClick={() =>
                    set({
                      rarities: on
                        ? filter.rarities.filter((entry) => entry !== rarity)
                        : [...filter.rarities, rarity],
                    })
                  }
                >
                  <span className="store-filter-gem" aria-hidden="true" />
                  <span className="store-filter-name">{t(`inventory.rarity.${rarity}`)}</span>
                  <span className="store-filter-count">{rarityCounts.get(rarity) ?? 0}</span>
                </button>
              )
            })}
        </div>
      </div>
      <div>
        <p className="store-filter-label" id="store-filter-price">
          {t('store.filter.price')}
        </p>
        <SegmentedControl
          fullWidth
          className="ink-seg wrap-segments"
          aria-labelledby="store-filter-price"
          value={filter.price}
          onChange={(price) => set({ price: price as StorePrice })}
          data={[
            { value: 'all', label: t('store.filter.priceAll') },
            { value: 'priced', label: t('store.filter.priced') },
            { value: 'unpriced', label: t('store.noValue') },
          ]}
        />
      </div>
      <Switch
        size="md"
        label={t('store.filter.templates')}
        checked={filter.templates}
        onChange={(event) => set({ templates: event.currentTarget.checked })}
      />
      <div className="store-filter-actions">
        <Button
          variant="subtle"
          disabled={filterCount(filter) === 0}
          onClick={() => onChange(noFilter)}
        >
          {t('store.clearFilters')}
        </Button>
        <Button size="md" onClick={onClose}>
          {t('store.showItems', { count: shown })}
        </Button>
      </div>
    </Stack>
  )
  const props = {
    opened: true,
    onClose,
    returnFocus: false,
    title: t('store.filters'),
    closeButtonProps: { 'aria-label': t('common.close'), size: 44 },
  } as const
  return phone ? (
    <Drawer {...props} position="bottom" size="auto">
      {body}
    </Drawer>
  ) : (
    <Modal {...props} centered size="md">
      {body}
    </Modal>
  )
}
