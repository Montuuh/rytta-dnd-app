import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv, runnerImport, type Plugin } from 'vite'
import { fileURLToPath, URL } from 'node:url'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { parseConfig } from './src/shared/lib/env-schema.ts'
import { mediaWorkerOrigin, paintingsBase } from './src/shared/lib/paintings.ts'
import { awakeUrl, bootFilesMark, bootScript, watchScript } from './src/shared/lib/boot-shape.ts'
import {
  bootFiles,
  bootSources,
  demoBootSources,
  writtenFiles,
  type Built,
} from './scripts/lib/boot-files.mts'
import { assetsNotFoundPage, headersFile } from './scripts/lib/security-headers.mts'
import { serviceWorkerSource, shellUrls } from './scripts/lib/service-worker.mts'

/**
 * Link previews need absolute image URLs. With VITE_SITE_URL (the public origin, no path) the
 * share image becomes absolute and og:url is added; without it the relative form stays.
 */
function absoluteShareUrls(siteUrl: string | undefined, base: string): Plugin {
  return {
    name: 'rytta-absolute-share-urls',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const origin = siteUrl?.trim().replace(/\/+$/, '')
        if (!origin) return html
        return html
          .replace(
            /(<meta (?:property="og:image"|name="twitter:image") content=")(\/[^"]*)(")/g,
            `$1${origin}$2$3`,
          )
          .replace(
            '<meta property="og:type"',
            `<meta property="og:url" content="${origin}${base}" />
    <meta property="og:type"`,
          )
      },
    },
  }
}

/**
 * RYT-262: writes into index.html what a device sees before the app runs: the decision for the boot
 * script and the page's shape, both from the app's own sources. The CSP hashes the built script.
 */
function bootShapes(server?: string, key?: string): Plugin {
  return {
    name: 'rytta-boot-shapes',
    transformIndexHtml: {
      order: 'pre',
      async handler(html) {
        const { module } = await runnerImport<{ bootFrames: () => string }>(
          '/src/app/boot-frames.ts',
          {
            configFile: false,
            logLevel: 'silent',
            resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
          },
        )
        return (
          html
            .replace('/* boot-watch */', () => watchScript())
            .replace('/* boot-shape */', () => bootScript(awakeUrl(server, key)))
            .replace('<!-- boot-frames -->', () => module.bootFrames())
            // RYT-301: the way to the server is open when the app asks for the first time.
            .replace(
              '<meta charset="UTF-8" />',
              (charset) =>
                charset +
                (server
                  ? `\n    <link rel="preconnect" href="${new URL(server).origin}" crossorigin />`
                  : ''),
            )
        )
      },
    },
  }
}

/** RYT-288: the names of the files each opening needs, written into the boot script of the build. */
function bootFileNames(live: boolean): Plugin {
  return {
    name: 'rytta-boot-files',
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle, chunk }) {
        if (!bundle || !chunk) return html
        const names = JSON.stringify(
          bootFiles(
            bundle as unknown as Built,
            chunk.fileName,
            live ? bootSources : demoBootSources,
          ),
        )
        if (!html.includes(bootFilesMark))
          throw new Error('[rytta] index.html has no place for the names of the boot files.')
        return html.replace(bootFilesMark, () => names)
      },
    },
  }
}

/** RYT-117: one id per build, baked into the bundle and written to `version.json` beside index.html. */
function buildVersion(buildId: string): Plugin {
  let outDir = 'dist'
  return {
    name: 'rytta-build-version',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      writeFileSync(
        resolve(outDir, 'version.json'),
        JSON.stringify({ id: buildId, builtAt: new Date().toISOString() }),
      )
    },
  }
}

/** RYT-128: the offline shell worker, with the shell files of this build's index.html. */
function offlineShell(buildId: string): Plugin {
  let outDir = 'dist'
  let base = '/'
  return {
    name: 'rytta-offline-shell',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
      base = config.base
    },
    closeBundle() {
      const html = readFileSync(resolve(outDir, 'index.html'), 'utf8')
      const { files, sets } = writtenFiles(html)
      const frame = sets.app!.map((at) => files[at]!)
      writeFileSync(
        resolve(outDir, 'sw.js'),
        serviceWorkerSource({ buildId, base, shell: shellUrls(html, base, frame) }),
      )
    },
  }
}

/**
 * RYT-116: `_headers` for Cloudflare Pages (read from the site root). The policy is generated from
 * the built index.html, so the CSP carries the SHA-256 of the inline boot script, and from the
 * backend URL the build already uses, so only that origin is allowed for data, images and audio.
 * It also writes the 404 page for missing build files (RYT-203).
 */
function securityHeaders(
  backendUrl: string | undefined,
  mediaUrls: Array<string | undefined>,
): Plugin {
  let outDir = 'dist'
  let assetsDir = 'assets'
  return {
    name: 'rytta-security-headers',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
      assetsDir = config.build.assetsDir
    },
    closeBundle() {
      const html = readFileSync(resolve(outDir, 'index.html'), 'utf8')
      writeFileSync(resolve(outDir, '_headers'), headersFile({ html, backendUrl, mediaUrls }))
      // RYT-203: a missing build file answers 404 instead of the app page (see the helper).
      writeFileSync(resolve(outDir, assetsDir, '404.html'), assetsNotFoundPage)
    },
  }
}

/**
 * The privacy policy and the terms as static pages at /privacy and /terms (English under /en/), so
 * crawlers that never run JavaScript or read the hash route, such as Google's brand verification,
 * find them. Same texts as the in-app page.
 */
type StaticLegalOptions = {
  base: string
  owner?: string
  contact?: string
  siteUrl?: string
  titleFont?: string
}
type StaticLegalModule = {
  staticLegalPages: (options: StaticLegalOptions) => { path: string; html: string }[]
}

function staticLegal(options: StaticLegalOptions): Plugin {
  let outDir = 'dist'
  let titleFont: string | undefined
  return {
    name: 'rytta-static-legal',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    writeBundle(_, bundle) {
      const file = Object.keys(bundle).find((name) =>
        /literata-latin-wght-normal[^/]*\.woff2$/.test(name),
      )
      titleFont = file && options.base + file
    },
    async closeBundle() {
      // Loaded through Vite so the app's '@/' imports resolve; the texts are the app's own.
      const { module } = await runnerImport<StaticLegalModule>('/src/pages/static-legal.ts', {
        configFile: false,
        logLevel: 'silent',
        resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
      })
      for (const page of module.staticLegalPages({ ...options, titleFont })) {
        const file = resolve(outDir, page.path)
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(file, page.html)
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode, command }) => {
  const buildId = `${(process.env.GITHUB_SHA ?? process.env.CF_PAGES_COMMIT_SHA ?? '').slice(0, 12) || 'local'}-${Date.now().toString(36)}`
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  // Reject unsafe credentials before Vite can inline them into a public bundle.
  parseConfig(env)
  // RYT-115: after deleting an account the app tells users with a remaining sign-in record whom to
  // write to. Without a published address that step reads "pending": warn, do not fail (CI has none).
  // The texts are approved: a live build (VITE_DATA_MODE=supabase) without them must not ship, so
  // it fails. Demo builds only warn. The browser-test builds are live-mode but deliberately
  // unconfigured, and say so with RYTTA_ALLOW_UNPUBLISHED_OWNER=1 (not a VITE_ variable, so it never
  // reaches the bundle).
  const missing = ['VITE_CONTACT_EMAIL', 'VITE_OWNER_NAME'].filter((name) => !env[name]?.trim())
  if (mode === 'production' && missing.length) {
    const message = `${missing.join(' and ')} ${missing.length > 1 ? 'are' : 'is'} empty: the privacy policy shows the owner or contact as pending and the account-deletion notice cannot offer a contact.`
    if (env.VITE_DATA_MODE === 'supabase' && process.env.RYTTA_ALLOW_UNPUBLISHED_OWNER !== '1')
      throw new Error(
        `[rytta] ${message} A live build (VITE_DATA_MODE=supabase) needs both: set VITE_CONTACT_EMAIL and VITE_OWNER_NAME as build variables.`,
      )
    console.warn(
      ['', `[rytta] ${message}`, '[rytta] Set both before the public launch.', ''].join('\n'),
    )
  }
  return {
    plugins: [
      react(),
      tailwindcss(),
      env.VITE_DATA_MODE === 'supabase'
        ? bootShapes(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY)
        : bootShapes(),
      bootFileNames(env.VITE_DATA_MODE === 'supabase'),
      buildVersion(buildId),
      offlineShell(buildId),
      securityHeaders(env.VITE_SUPABASE_URL, [
        env.VITE_MEDIA_URL || mediaWorkerOrigin,
        env.VITE_MEDIA_PUBLIC_URL,
        paintingsBase,
      ]),
      absoluteShareUrls(env.VITE_SITE_URL, env.VITE_BASE_PATH || '/'),
      staticLegal({
        base: env.VITE_BASE_PATH || '/',
        owner: env.VITE_OWNER_NAME,
        contact: env.VITE_CONTACT_EMAIL,
        siteUrl: env.VITE_SITE_URL,
      }),
    ],
    define: { __APP_BUILD__: JSON.stringify(command === 'build' ? buildId : 'dev') },
    base: env.VITE_BASE_PATH || '/',
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    // RYT-008: each language's SRD glossary text is one lazy chunk (~0.5 MB, ~120 kB gzip),
    // loaded only when a definition is opened. App chunks stay far below this limit.
    build: {
      chunkSizeWarningLimit: 600,
      // RYT-276: the source is public. The maps are beside the files and no file names them, so only
      // whoever reads the trace of a failure downloads one (scripts/failures/trace.mjs).
      sourcemap: 'hidden',
      rollupOptions: {
        output: {
          // RYT-117: the interface catalogues are one lazy chunk per language; a stable name
          // tells them apart from the glossary and bestiary content chunks that are also en/es.
          chunkFileNames: (chunk) =>
            /\/shared\/i18n\/(en|es)\.ts$/.test(chunk.facadeModuleId ?? '')
              ? 'assets/catalogue-[name]-[hash].js'
              : 'assets/[name]-[hash].js',
          // RYT-116: Zod and the module that turns its compiler off share one chunk, so the
          // setting runs before any other chunk builds a schema (see src/shared/lib/zod-jitless.ts).
          codeSplitting: {
            // RYT-288: what every screen uses goes in files of its own, which a release that does not
            // touch them leaves in the browser's cache. The rest is divided by who uses it.
            groups: [
              {
                name: 'schemas',
                test: /node_modules[\\/]zod[\\/]|zod-jitless\.ts$/,
              },
              {
                name: 'react',
                test: /node_modules[\\/](react|react-dom|scheduler|react-router|use-sync-external-store|@tanstack[\\/](react-query|query-core)|i18next|react-i18next|html-parse-stringify)[\\/]/,
              },
              {
                name: 'mantine',
                test: /node_modules[\\/](@mantine[\\/](core|hooks)|@floating-ui|react-remove-scroll|react-transition-group)[\\/]/,
              },
              { name: 'supabase', test: /node_modules[\\/]@supabase[\\/]/ },
              { name: 'icons', test: /node_modules[\\/]lucide-react[\\/]/ },
              // The styles of the campaign's screens stay in one file, in the order in which the app
              // imports them: they lean on each other's classes and on who comes last. Out of it stay
              // what the first frame needs and the four places that few people open.
              {
                name: 'screens',
                test: /src[\\/](?:pages|features[\\/](?!tabletop|chronicles|admin|content-library)[^\\/]+|shared(?![\\/]ui[\\/](?:art|load-error|page-frame|part-boundary)\.))[\\/].*\.css$/,
              },
              { name: 'glyphs', test: /src[\\/]shared[\\/]ui[\\/]glyphs[\\/]/ },
            ],
          },
        },
      },
    },
  }
})
