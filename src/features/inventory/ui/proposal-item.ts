import type { ItemProposal } from '../domain/catalogue'

/** What a proposal shows of its item: its own picture, else those of the item a change starts from. */
export const proposalItem = ({ draft, current, image_path }: ItemProposal) => ({
  icon: draft.icon,
  category: draft.category,
  rarity: draft.rarity,
  image_path: image_path ?? current?.image_path ?? null,
  basic_key: current?.basic_key ?? null,
})
