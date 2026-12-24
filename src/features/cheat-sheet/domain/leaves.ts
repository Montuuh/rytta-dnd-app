export type LeafKey = 'combat' | 'conditions' | 'checks' | 'road' | 'mine'

/**
 * The leaves in the order they stand, which is the order they are swiped in. The frame draws their
 * names before the leaves have loaded, so a leaf is offered from here.
 */
export const leafKeys: readonly LeafKey[] = ['combat', 'conditions', 'checks', 'road', 'mine']
export const firstLeaf: LeafKey = 'combat'

export const isLeaf = (value: unknown): value is LeafKey =>
  (leafKeys as readonly unknown[]).includes(value)
