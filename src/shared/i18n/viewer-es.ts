import type { viewerEn } from './viewer-en'

/** RYT-098: el visor de zoom; RYT-230: la ventana de imagen que lo abre. */
export const viewerEs = {
  'viewer.close': 'Cerrar la imagen',
  'viewer.zoom': 'Ampliar',
  'viewer.enlarge': 'Ver en grande',
  'viewer.loading': 'Cargando la imagen',
  'viewer.unavailable': 'No se puede mostrar esta imagen ahora.',
  'viewer.open': 'Ver la imagen de {{name}}',
  'viewer.alt': 'Imagen de {{name}}',
} satisfies Record<keyof typeof viewerEn, string>
