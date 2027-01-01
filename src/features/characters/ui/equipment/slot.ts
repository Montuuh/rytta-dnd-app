import { WornParty, WornView, type Part } from './parts'

/** RYT-291: what characters wear, placed by the app in the inventory page. Each part loads when it shows. */
export const equipmentSlot: Part = { View: WornView, Party: WornParty }
