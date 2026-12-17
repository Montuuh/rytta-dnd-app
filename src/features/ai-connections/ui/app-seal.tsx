/** An AI app's mark: its initial in a wax-seal disc. The name beside it is what identifies it. */
export function AppSeal({ name, size = 'lg' }: { name: string; size?: 'md' | 'lg' }) {
  const initial = Array.from(name.trim())[0]?.toLocaleUpperCase() ?? '?'
  return (
    <span className="ai-seal" data-size={size} aria-hidden="true">
      {initial}
    </span>
  )
}
