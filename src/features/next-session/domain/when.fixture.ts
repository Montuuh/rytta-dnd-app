/** How a date is said, in both languages. The notices on the phone are checked against this table. */
export const whenCases = [
  {
    day: '2027-01-07',
    time: '19:00',
    es: 'jueves 7 de enero, 19:00',
    en: 'Thursday, January 7, 7:00 PM',
  },
  {
    day: '2027-01-09',
    time: '09:05',
    es: 'sábado 9 de enero, 09:05',
    en: 'Saturday, January 9, 9:05 AM',
  },
  {
    day: '2026-12-31',
    time: '23:59',
    es: 'jueves 31 de diciembre, 23:59',
    en: 'Thursday, December 31, 11:59 PM',
  },
  {
    day: '2027-01-01',
    time: '00:30',
    es: 'viernes 1 de enero, 00:30',
    en: 'Friday, January 1, 12:30 AM',
  },
  {
    day: '2028-02-29',
    time: '12:00',
    es: 'martes 29 de febrero, 12:00',
    en: 'Tuesday, February 29, 12:00 PM',
  },
  {
    day: '2027-09-01',
    time: '18:30',
    es: 'miércoles 1 de septiembre, 18:30',
    en: 'Wednesday, September 1, 6:30 PM',
  },
] as const
