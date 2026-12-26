/** An address without one parameter, which was only an instruction to the place it opened. */
export function withoutParam(params: URLSearchParams, name: string) {
  const next = new URLSearchParams(params)
  next.delete(name)
  return next
}
