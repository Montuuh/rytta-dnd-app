import { useEffect, useEffectEvent } from 'react'
// Its listener has to be before the one below, which stops the key.
import './second-tap'

/*
 * The full-screen layers own the keyboard while they are open: Escape closes the topmost one and
 * nothing under it, and one that takes the arrows keeps them from the viewer behind. Mantine's modals
 * and drawers each listen for Escape on the window in the capture phase, in the order they mounted, so
 * a drawer under a viewer would close with it. This listener is registered when the module loads,
 * before any component that opens a layer can mount its drawer, and stops the event while one is open.
 */
type Step = (by: -1 | 1) => void
type Layer = { close: () => void; step?: Step }
const layers: Layer[] = []
const arrows: Partial<Record<string, -1 | 1>> = { ArrowLeft: -1, ArrowRight: 1 }
if (typeof window !== 'undefined')
  window.addEventListener(
    'keydown',
    (event) => {
      const layer = layers.at(-1)
      if (event.isComposing || !layer) return
      const by = arrows[event.key]
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        layer.close()
      } else if (by && layer.step && !event.altKey && !event.ctrlKey && !event.metaKey) {
        event.stopImmediatePropagation()
        layer.step(by)
      }
    },
    { capture: true },
  )

/** For a layer the side arrows do nothing in, over one that would take them. */
export const stay: Step = () => {}

/** While `opened`, Escape is this layer's and nobody else's; with `step`, so are the side arrows. */
export function useTopLayerKeys(opened: boolean, close: () => void, step?: Step) {
  const onClose = useEffectEvent(close)
  const onStep = useEffectEvent<Step>((by) => step?.(by))
  const steps = step !== undefined
  useEffect(() => {
    if (!opened) return
    const layer: Layer = {
      close: () => onClose(),
      ...(steps && { step: (by: -1 | 1) => onStep(by) }),
    }
    layers.push(layer)
    return () => {
      layers.splice(layers.indexOf(layer), 1)
    }
  }, [opened, steps])
}
