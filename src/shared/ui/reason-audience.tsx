import { Eye } from 'lucide-react'
import './reason-audience.css'

/** RYT-254 (Q2): the line under a gold reason saying who will read it ("Lo verá Arin"). */
export function ReasonAudience({ children }: { children: string }) {
  return (
    <span className="reason-seen">
      <Eye size={14} aria-hidden="true" />
      {children}
    </span>
  )
}
