import type { Both, Section, SrdSource } from './lines'

/** Its numbers follow the language, not the reader's unit: the Spanish table is its own. */
export type Pace = {
  id: string
  name: Both
  hour: Both
  day: Both
  /** The day, for the whole sheet: apart from the hour at a glance. */
  glance: Both
  text: Both
}

export const travelPace: { title: Both; source: SrdSource; rows: Pace[] } = {
  title: { es: 'Ritmo de viaje', en: 'Travel pace' },
  source: { doc: '5.2.1', page: { en: 12, es: 13 } },
  rows: [
    {
      id: 'pace.fast',
      name: { es: 'Rápido', en: 'Fast' },
      hour: { es: '6 km/h', en: '4 mph' },
      day: { es: '45 km al día', en: '30 miles per day' },
      glance: { es: '45 km/día', en: '30 miles/day' },
      text: {
        es: 'Desventaja en Percepción, Supervivencia y Sigilo.',
        en: 'Disadvantage on Perception, Survival and Stealth.',
      },
    },
    {
      id: 'pace.normal',
      name: { es: 'Normal', en: 'Normal' },
      hour: { es: '4,5 km/h', en: '3 mph' },
      day: { es: '36 km al día', en: '24 miles per day' },
      glance: { es: '36 km/día', en: '24 miles/day' },
      text: { es: 'Desventaja en Sigilo.', en: 'Disadvantage on Stealth.' },
    },
    {
      id: 'pace.slow',
      name: { es: 'Lento', en: 'Slow' },
      hour: { es: '3 km/h', en: '2 mph' },
      day: { es: '27 km al día', en: '18 miles per day' },
      glance: { es: '27 km/día', en: '18 miles/day' },
      text: {
        es: 'Ventaja en Percepción y Supervivencia.',
        en: 'Advantage on Perception and Survival.',
      },
    },
  ],
}

export const roadSections: Section[] = [
  {
    id: 'light',
    title: { es: 'Luz y visión', en: 'Light and sight' },
    lines: [
      {
        id: 'light.dim',
        entry: 'rule.lightly-obscured',
        name: { es: 'Luz tenue', en: 'Dim Light' },
        text: {
          es: 'Desventaja en Percepción para ver.',
          en: 'Disadvantage on Perception to see.',
        },
      },
      {
        id: 'light.darkness',
        entry: 'rule.heavily-obscured',
        name: { es: 'Oscuridad', en: 'Darkness' },
        text: {
          es: 'Al mirar ahí es como si estuvieras cegado.',
          en: 'You’re Blinded when you try to see there.',
        },
        glance: { text: { es: 'Cegado al mirar ahí.', en: 'Blinded when looking into it.' } },
      },
    ],
  },
  {
    id: 'dangers',
    title: null,
    lines: [
      {
        id: 'hazard.falling',
        entry: 'hazard.falling',
        name: { es: 'Caer', en: 'Falling' },
        text: {
          es: '1d6 por cada {10}, hasta 20d6, y derribado. Al agua, reacción: CD 15 de Atletismo o Acrobacias para la mitad.',
          en: '1d6 per {10}, up to 20d6, and you’re Prone. Into water, Reaction: DC 15 Athletics or Acrobatics for half.',
        },
        glance: {
          text: {
            es: '1d6 cada {10}, hasta 20d6, y derribado. Al agua, reacción: Atletismo o Acrobacias CD 15, la mitad.',
            en: '1d6 per {10}, up to 20d6, and Prone. Into water, Reaction: DC 15 Athletics or Acrobatics for half.',
          },
        },
      },
      {
        id: 'hazard.suffocation',
        entry: 'hazard.suffocation',
        name: { es: 'Quedarse sin aire', en: 'Suffocation' },
        text: {
          es: 'Aguantas 1 + mod. de CON minutos, al menos 30 segundos. Después, +1 de cansancio al final de cada turno tuyo.',
          en: 'You hold your breath 1 + Con modifier minutes, at least 30 seconds. Then +1 Exhaustion at the end of each of your turns.',
        },
        glance: {
          text: {
            es: 'Aguantas 1 + mod. de CON minutos, mínimo 30\u00a0s. Luego, +1 de cansancio cada turno.',
            en: 'You last 1 + Con modifier minutes, 30\u00a0s at least. Then +1 Exhaustion each turn.',
          },
        },
      },
    ],
  },
  {
    id: 'jump',
    title: { es: 'Saltar', en: 'Jumping' },
    glance: { es: 'Saltar con 3 m de carrera', en: 'Jumping, 10-foot run-up' },
    lines: [
      {
        id: 'rule.long-jump',
        entry: 'rule.long-jump',
        name: { es: 'Longitud', en: 'Long Jump' },
        text: {
          es: '30 cm × tu puntuación de FUE, con 3 m de carrera. En parado, la mitad.',
          en: 'As many feet as your Str score, with a 10-foot run-up. Standing, half.',
        },
        glance: {
          text: {
            es: '30 cm × FUE. En parado, la mitad.',
            en: 'Your Str score in feet. Standing, half.',
          },
        },
      },
      {
        id: 'rule.high-jump',
        entry: 'rule.high-jump',
        name: { es: 'Altura', en: 'High Jump' },
        text: {
          es: '90 cm + 30 cm × tu mod. de FUE, con 3 m de carrera. En parado, la mitad.',
          en: '3 + your Str modifier, in feet, with a 10-foot run-up. Standing, half.',
        },
        glance: {
          text: {
            es: '90 cm + 30 cm × mod. de FUE. En parado, la mitad.',
            en: '3 + Str modifier, in feet. Standing, half.',
          },
        },
      },
    ],
  },
]
