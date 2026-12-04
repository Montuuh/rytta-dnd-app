import { useRef, useState, type KeyboardEvent } from 'react'

const STOP = 'data-mantine-stop-propagation'

/**
 * A Mantine Menu inside a modal or drawer closes on Escape only once the focus is in its
 * dropdown. Until then Escape reaches the overlay under it, which closes with the menu. While the
 * menu is open its button carries the mark Mantine overlays skip, and Escape on it closes the menu.
 * The menu's focus trap may still move the focus into the closing dropdown, so once it has closed
 * a focus left there or on the page goes back to the button.
 */
export function useMenuEscape() {
  const [opened, setOpened] = useState(false)
  const escaped = useRef<HTMLElement | null>(null)
  return {
    menu: {
      opened,
      onChange: setOpened,
      onExitTransitionEnd: () => {
        const button = escaped.current
        escaped.current = null
        if (!button) return
        requestAnimationFrame(() => {
          const active = document.activeElement
          const lost =
            !active ||
            active === document.body ||
            !active.isConnected ||
            active.closest('[data-menu-dropdown]') !== null
          if (button.isConnected && lost) button.focus()
        })
      },
    },
    target: {
      [STOP]: opened ? 'true' : undefined,
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (!opened || event.key !== 'Escape') return
        event.preventDefault()
        escaped.current = event.currentTarget
        setOpened(false)
      },
    },
  }
}
