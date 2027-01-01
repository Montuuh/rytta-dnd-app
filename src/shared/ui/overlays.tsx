import {
  Drawer as MantineDrawer,
  Modal as MantineModal,
  type DrawerProps,
  type DrawerRootProps,
  type ModalProps,
  type ModalRootProps,
} from '@mantine/core'
import { useTopmost } from './topmost'
import { useBackToClose } from './use-back-to-close'

/**
 * Mantine's Modal and Drawer with phone and browser Back wired in (`useBackToClose`): Back closes
 * the overlay and the page stays. Use these instead of the Mantine components so every overlay
 * behaves the same. Of several open, Escape closes the last one only. `onClose` must be idempotent; an overlay that refuses to close while busy
 * should also refuse Escape and its close button.
 */
export function Modal(props: ModalProps) {
  useBackToClose(props.opened, props.onClose)
  const top = useTopmost(props.opened)
  return <MantineModal {...props} closeOnEscape={top && (props.closeOnEscape ?? true)} />
}

export function Drawer(props: DrawerProps) {
  useBackToClose(props.opened, props.onClose)
  const top = useTopmost(props.opened)
  return <MantineDrawer {...props} closeOnEscape={top && (props.closeOnEscape ?? true)} />
}

/** `Drawer.Root` with Back wired in, for a drawer that composes its own header (Drawer.Header). */
export function DrawerRoot(props: DrawerRootProps) {
  useBackToClose(props.opened, props.onClose)
  const top = useTopmost(props.opened)
  return <MantineDrawer.Root {...props} closeOnEscape={top && (props.closeOnEscape ?? true)} />
}

/** `Modal.Root` with Back wired in, for a dialog that composes its own title (Modal.Title). */
export function ModalRoot(props: ModalRootProps) {
  useBackToClose(props.opened, props.onClose)
  const top = useTopmost(props.opened)
  return <MantineModal.Root {...props} closeOnEscape={top && (props.closeOnEscape ?? true)} />
}
