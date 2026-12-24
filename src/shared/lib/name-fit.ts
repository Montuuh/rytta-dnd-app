/**
 * Under a face, a name breaks between words only. One word too long for the column makes the name
 * `small`, and one that would not fit even so leaves it on one line that ends in "…" (`cut`).
 */
export const nameFit = (name: string) => {
  const longest = Math.max(...name.split(/\s+/).map((word) => word.length))
  return longest > 9 ? 'cut' : longest > 7 ? 'small' : undefined
}
