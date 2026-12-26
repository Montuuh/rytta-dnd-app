import { readMarks, type Marks } from '../domain/marks'

/** On this device, so what was closed without signal is not opened again by a reload. */
const keyOf = (userId: string) => `rytta.show.marks.${userId}`

export function loadMarks(userId: string): Marks {
  try {
    return readMarks(localStorage.getItem(keyOf(userId)))
  } catch {
    return {}
  }
}
export function saveMarks(userId: string, marks: Marks) {
  try {
    if (Object.keys(marks).length === 0) localStorage.removeItem(keyOf(userId))
    else localStorage.setItem(keyOf(userId), JSON.stringify(marks))
  } catch {
    // A blocked storage: they last as long as the page.
  }
}
