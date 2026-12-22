import { createTheme, defaultVariantColorsResolver, type MantineColorsTuple } from '@mantine/core'
import {
  classThemeIds,
  classThemes,
  paletteName,
  primaryShade,
  type ClassThemeId,
} from '@/shared/theme'
import { acceptTrueMinus } from '@/shared/ui/true-minus'

/** Every class palette is registered so the primary color can switch without a reload. */
const classPalettes = Object.fromEntries(
  classThemeIds.map((id) => [paletteName(id), [...classThemes[id].palette] as MantineColorsTuple]),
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
    // Filled primary controls use the theme's on-accent token (verified by the contrast test).
    variantColorResolver: (input) => {
      const colors = defaultVariantColorsResolver(input)
      const primary = (input.color ?? input.theme.primaryColor) === input.theme.primaryColor
      if (input.variant === 'filled' && primary) return { ...colors, color: 'var(--app-on-accent)' }
      // The light variant of the primary colour reads as a tinted, outlined action in every theme;
      // Mantine's own tint is near-black on near-black in the dark themes and looks disabled.
      if (input.variant === 'light' && primary)
        return {
          ...colors,
          background: 'color-mix(in srgb, var(--app-accent) 16%, var(--app-surface))',
          hover: 'color-mix(in srgb, var(--app-accent) 26%, var(--app-surface))',
          color: 'var(--app-accent)',
          border: '1px solid color-mix(in srgb, var(--app-accent) 55%, transparent)',
        }
      return colors
    },
    fontFamily: "'Inter Variable', Inter, ui-sans-serif, system-ui, sans-serif",
    headings: { fontFamily: 'Georgia, Cambria, serif', fontWeight: '500' },
    defaultRadius: 'md',
    cursorType: 'pointer',
    components: {
      // A-3: Mantine draws a dialog's title row as a <header>, which counts as a second banner beside
      // the app's own. Here, not in shared/ui/overlays, so the dialogs that use Mantine directly follow.
      ModalHeader: { defaultProps: { component: 'div' } },
      DrawerHeader: { defaultProps: { component: 'div' } },
      // Mantine draws the line between a menu's groups without a role: only the eye would see it.
      MenuDivider: { defaultProps: { role: 'separator' } },
      Alert: { defaultProps: { closeButtonLabel: closeLabel } },
      Notification: { defaultProps: { closeButtonProps: { 'aria-label': closeLabel, size: 44 } } },
      Button: { defaultProps: { size: 'md' }, styles: { root: { minHeight: 44 } } },
      NumberInput: { defaultProps: { onBeforeInput: acceptTrueMinus } },
      NativeSelect: { styles: { input: { minHeight: 44 } } },
      SegmentedControl: {
        styles: {
          label: { minHeight: 44, display: 'flex', alignItems: 'center', justifyContent: 'center' },
        },
      },
      Tooltip: { classNames: { tooltip: 'app-tooltip' } },
      Paper: { defaultProps: { withBorder: true } },
    },
  })
}

export const theme = createAppTheme()
