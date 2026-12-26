import {
  createTheme,
  defaultVariantColorsResolver,
  type MantineColorsTuple,
  type MantineTheme,
} from '@mantine/core'
import {
  classThemeIds,
  classThemes,
  paletteName,
  primaryShade,
  type ClassThemeId,
} from '@/shared/theme'
import { tabRow } from '@/shared/ui/tab-row'

/** Every class palette is registered so the primary color can switch without a reload. */
const classPalettes = Object.fromEntries(
  classThemeIds.map((id) => [paletteName(id), [...classThemes[id].palette] as MantineColorsTuple]),
)

type Pressed = { variant?: string; color?: string }

/**
 * The four roles of a button (ADR 083, controls.css): metal is the main action, leather any other, wax what
 * cannot be undone, and a quiet word (red when it takes something away) the rest.
 */
export function buttonRole({ variant = 'filled', color }: Pressed) {
  const red = color === 'red'
  if (variant === 'subtle' || variant === 'transparent') return red ? 'btn-red' : 'btn-quiet'
  if (red) return 'btn-wax'
  return variant === 'filled' ? 'btn-metal' : 'btn-leather'
}

/** What a notice says by its colour, in the theme's own inks: Mantine's yellow and red are not ours. */
const tones: Record<string, string> = {
  red: 'danger',
  yellow: 'warn',
  orange: 'warn',
  blue: 'info',
  green: 'success',
}

/** Mantine writes a button's colours on the element, where no stylesheet reaches: they are taken away. */
const unset = (part: 'button' | 'ai') =>
  Object.fromEntries(
    ['bg', 'hover', 'color', 'bd', 'hover-color'].map((name) => [`--${part}-${name}`, '']),
  )

/** `closeLabel` names every alert and notification close button (RYT-108); the provider passes
 * the translated word so the theme follows the language. */
export function createAppTheme(classTheme: ClassThemeId = 'default', closeLabel = 'Close') {
  return createTheme({
    primaryColor: paletteName(classTheme),
    colors: {
      dark: [
        '#f5ebd6',
        '#e5d5bc',
        '#cbb699',
        '#a88f70',
        '#4d3828',
        '#3a2a1e',
        '#2a1f16',
        '#1e1610',
        '#140f0b',
        '#0c0906',
      ],
      ...classPalettes,
    },
    primaryShade,
    autoContrast: true,
    // Buttons take their looks from controls.css. What is left here (badges, notices) says something and
    // is not pressed, so in the primary colour it is ink, never the metal of an action.
    variantColorResolver: (input) => {
      const colors = defaultVariantColorsResolver(input)
      const tone = tones[input.color ?? '']
      if (tone && input.variant === 'light')
        return { ...colors, background: `var(--${tone}-soft)`, color: `var(--${tone})` }
      if ((input.color ?? input.theme.primaryColor) !== input.theme.primaryColor) return colors
      const [ground, ink] = ['var(--app-bg)', 'var(--app-text)']
      if (input.variant === 'filled')
        return { ...colors, background: ink, hover: ink, color: ground }
      if (input.variant === 'light')
        return { ...colors, background: 'var(--app-raised)', hover: 'var(--app-hover)', color: ink }
      if (input.variant === 'outline')
        return { ...colors, color: ink, border: '1px solid var(--app-muted)' }
      return colors
    },
    fontFamily: "'Inter Variable', Inter, ui-sans-serif, system-ui, sans-serif",
    headings: { fontFamily: 'var(--font-title)', fontWeight: '500' },
    radius: {
      xs: 'var(--r-1)',
      sm: 'var(--r-1)',
      md: 'var(--r-2)',
      lg: 'var(--r-3)',
      xl: 'var(--r-round)',
    },
    shadows: {
      xs: 'var(--lift-1)',
      sm: 'var(--lift-1)',
      md: 'var(--lift-2)',
      lg: 'var(--lift-2)',
      xl: 'var(--lift-3)',
    },
    defaultRadius: 'md',
    cursorType: 'pointer',
    components: {
      // A-3: Mantine draws a dialog's title row as a <header>, which counts as a second banner beside
      // the app's own. Here, not in shared/ui/overlays, so the dialogs that use Mantine directly follow.
      ModalHeader: { defaultProps: { component: 'div' } },
      DrawerHeader: { defaultProps: { component: 'div' } },
      // Every drawer that rises from the foot of the window is one sheet (controls.css).
      Drawer: {
        classNames: (_theme: MantineTheme, { position }: { position?: string }) => ({
          root: position === 'bottom' ? 'bottom-sheet' : '',
        }),
      },
      // Mantine draws the line between a menu's groups without a role: only the eye would see it.
      MenuDivider: { defaultProps: { role: 'separator' } },
      Alert: { defaultProps: { closeButtonLabel: closeLabel } },
      Notification: { defaultProps: { closeButtonProps: { 'aria-label': closeLabel, size: 44 } } },
      Button: {
        defaultProps: { size: 'md' },
        styles: { root: { minHeight: 44 } },
        classNames: (_theme: MantineTheme, props: Pressed) => ({ root: buttonRole(props) }),
        vars: () => ({ root: unset('button') }),
      },
      ActionIcon: {
        classNames: (_theme: MantineTheme, props: Pressed) => ({ root: buttonRole(props) }),
        vars: () => ({ root: unset('ai') }),
      },
      TabsList: { defaultProps: { ref: tabRow } },
      Tooltip: { classNames: { tooltip: 'app-tooltip' } },
      Paper: { defaultProps: { withBorder: true } },
    },
  })
}

export const theme = createAppTheme()
