import { createLucideIcon } from 'lucide-react'

/** The group's sack: the stash wherever it is named (RYT-265). */
export const SackIcon = createLucideIcon('Sack', [
  [
    'path',
    {
      d: 'M9 7.5c-3.5 2.5-5.5 5.7-5.5 9 0 3.5 2.5 5 8.5 5s8.5-1.5 8.5-5c0-3.3-2-6.5-5.5-9',
      key: 'body',
    },
  ],
  ['path', { d: 'M8.5 7.5h7', key: 'tie' }],
  ['path', { d: 'M9 7.5 7.5 3c1.5.9 3 .9 4.5 0 1.5.9 3 .9 4.5 0L15 7.5', key: 'mouth' }],
])
