import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { notifications } from '@mantine/notifications'
import { useTranslation } from 'react-i18next'
import { UNSAFE_NavigationContext } from 'react-router'
import { afterOverlayEntriesSettle, useBackToClose } from './use-back-to-close'

/** How a page is left: any move of the router (a link, a jump), Back, or the Player view. */
export type WayOut = 'route' | 'back' | 'view'

/** The page that holds its ways out, for the one that does not go through the router. */
let holdView: ((go: () => void) => void) | null = null
/** Enters or leaves the Player view: it changes who looks, not the address, and may be held too. */
export const changeView = (go: () => void) => (holdView ? holdView(go) : go())

type Router = {
  push: (...args: never[]) => void
  replace: (...args: never[]) => void
}
/** Every push and replace goes through `moved` until the returned function lets go. */
function holdRouter(router: Router, moved: (go: () => void) => void) {
  const { push, replace } = router
  router.push = (...args) => moved(() => push.apply(router, args))
  router.replace = (...args) => moved(() => replace.apply(router, args))
  return () => {
    router.push = push
    router.replace = replace
  }
}

/**
 * Holds every way out of a page while `holding`: text the browser could not keep would go with it.
 * `ask` gets the way and what to do after a yes; `stay` holds Back again after a no.
 *
 * Router moves are held at the navigator because the app has no data router, whose blocker would
 * be the other way. Moves of the page itself go through `leave`, which nothing holds.
 */
export function useWaysOut(holding: boolean, ask: (way: WayOut, go: () => void) => void) {
  const { navigator: router } = useContext(UNSAFE_NavigationContext)
  const [back, setBack] = useState(true)
  const [gone, setGone] = useState(false)
  const passing = useRef(false)
  const asked = useRef(ask)
  useEffect(() => {
    asked.current = ask
  })
  const held = holding && !gone

  const pass = (go: () => void) => {
    passing.current = true
    try {
      go()
    } finally {
      passing.current = false
    }
  }

  useLayoutEffect(() => {
    if (!held) return
    return holdRouter(router, (go) => {
      if (passing.current) go()
      else asked.current('route', go)
    })
  }, [held, router])

  useBackToClose(held && back, () => {
    setBack(false)
    asked.current('back', () => window.history.back())
  })

  useEffect(() => {
    if (!held) return
    const hold = (go: () => void) => asked.current('view', go)
    holdView = hold
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', onUnload)
    return () => {
      if (holdView === hold) holdView = null
      window.removeEventListener('beforeunload', onUnload)
    }
  }, [held])

  return {
    stay: () => setBack(true),
    /** Goes, with the history entries this page and its dialogs held given back first. */
    leave: async (go: () => void, mayReturn = false) => {
      if (!holding) return pass(go)
      setGone(true)
      const from = window.location.pathname
      await afterOverlayEntriesSettle()
      // A second look: the entry goes back once React has committed that nothing is held.
      await afterOverlayEntriesSettle()
      pass(go)
      // Choosing who to look as may be given up, and the page is still here.
      if (mayReturn) setGone(false)
      // An action of the address (`?do=`) stays on the page, and may be given up too. It is held
      // again once the action has taken itself off the address.
      else if (window.location.pathname === from) window.setTimeout(() => setGone(false), 100)
    },
  }
}

/**
 * Says once, after a page is left by any way, that what was typed waits on this device. `kept` is
 * asked when the page is already gone: signing out takes the text away and says so itself.
 */
export function useKeptNotice(kept: () => boolean) {
  const { t } = useTranslation()
  const latest = useRef({ kept, t })
  useEffect(() => {
    latest.current = { kept, t }
  })
  const here = useRef(false)
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
      window.setTimeout(() => {
        const { kept, t } = latest.current
        if (!here.current && kept())
          notifications.show({ id: 'text-kept', message: t('cover.write.staysHere') })
      }, 60)
    }
  }, [])
}
