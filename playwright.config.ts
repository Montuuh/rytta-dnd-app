import { existsSync } from 'node:fs'
import { defineConfig, devices, webkit } from '@playwright/test'

// RYT-117: scroll anchoring differs between engines, so the long-list scroll spec also runs in
// WebKit when it is installed here (`npx playwright install webkit`); without it the projects are
// left out and only Chromium runs the spec.
const hasWebkit = (() => {
  try {
    return existsSync(webkit.executablePath())
  } catch {
    return false
  }
})()

// The owner's .env.local sets the public contact; specs always see the unconfigured state. An
// explicit empty value in the process environment wins over every .env file.
const unconfigured = {
  VITE_CONTACT_EMAIL: '',
  VITE_OWNER_NAME: '',
  VITE_SITE_URL: '',
  // RYT-157: no real bot check in test builds, even when a local .env sets the site key.
  VITE_TURNSTILE_SITE_KEY: '',
  // RYT-198: the media Worker client talks to the fixture's Storage routes, whatever .env.local sets.
  VITE_MEDIA_URL: 'https://rytta-test.supabase.co',
  VITE_MEDIA_PUBLIC_URL: '',
  // Live-mode builds fail without an owner and contact; the test builds opt out explicitly.
  RYTTA_ALLOW_UNPUBLISHED_OWNER: '1',
}

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // Tests are CPU-bound (axe, layout); local machines have spare cores, CI keeps the default.
  workers: process.env.CI ? undefined : '75%',
  // A cold page boot under a full parallel run can pass the 5s default; waiting longer never
  // weakens an assertion.
  expect: { timeout: 10_000 },
  // The long journeys take 10 s alone and up to 45 s in a full run on this machine.
  timeout: 60_000,
  reporter: [['list'], ['html', { open: 'never' }]],
  // RYT-128: the offline shell worker is off for every spec except the one that tests it, so caching
  // never changes what another spec sees.
  use: {
    baseURL: 'http://127.0.0.1:4173/rytta-dnd-app/',
    trace: 'retain-on-failure',
    serviceWorkers: 'block',
  },
  // Bundles only: type checking is part of npm run check, not of every e2e start.
  webServer: [
    {
      command:
        'npx vite build --base=/rytta-dnd-app/ && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort --base=/rytta-dnd-app/',
      url: 'http://127.0.0.1:4173/rytta-dnd-app/',
      reuseExistingServer: false,
      env: { VITE_DATA_MODE: 'demo', ...unconfigured },
    },
    {
      command:
        'npx vite build --base=/rytta-dnd-app/ --outDir=dist-identity && npm run preview -- --host 127.0.0.1 --port 4174 --strictPort --base=/rytta-dnd-app/ --outDir=dist-identity',
      url: 'http://127.0.0.1:4174/rytta-dnd-app/',
      reuseExistingServer: false,
      env: {
        VITE_DATA_MODE: 'supabase',
        VITE_SUPABASE_URL: 'https://rytta-test.supabase.co',
        VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_browser_test_fixture',
        ...unconfigured,
      },
    },
    {
      // RYT-116: the root-path build Cloudflare serves, with the headers from its `_headers` file.
      command:
        'npx vite build --base=/ --outDir=dist-headers && node scripts/serve-with-headers.mjs dist-headers 4175',
      url: 'http://127.0.0.1:4175/',
      reuseExistingServer: false,
      env: {
        VITE_DATA_MODE: 'supabase',
        VITE_SUPABASE_URL: 'https://rytta-test.supabase.co',
        VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_browser_test_fixture',
        ...unconfigured,
      },
    },
  ],
  projects: [
    // RYT-116: the production build at the site root, served with the generated `_headers`.
    {
      name: 'security-headers',
      testMatch: '**/security-headers.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 1000 },
        baseURL: 'http://127.0.0.1:4175/',
      },
    },
    {
      name: 'desktop',
      testIgnore:
        '**/{session-journal,identity,characters,character-sheet,inventory,equipment,secrets,shops,campaign-items,item-proposals,trades,combat,glossary,roster,bestiary,bestiary-official,encounter-builder,tabletop,map-fight,username,rest,library,account,network-budget,live-changes,list-scroll,overlay-back,level-up,table-screen,phone-map,dice,casting,security-headers,email-auth,offline-shell,account-help,admin,admin-ai,quests,chronicles-cover,chronicles-cast,chronicles-album,chronicles-map,chronicles-factions,chronicles-book,chronicles-blocks,chronicles-live-notes,chronicles-edit,treasury,market,reward,fixes,gold,campaign-content,pack-rules,pack-items,pack-classes,tarot-hand,spell-library,glossary-demo,content-choice,campaign-ready,pack-origins,pack-images,magic-items,quick-switcher,ai-import,ai-forge,media-fallback,ai-connections,table-join,starting-kit,dm-command-centre,news,table-search,chronicles-summary,chronicles-close,next-session-dm,next-session,notices,stash,stash-loot,loot-cart,stash-news,showing-player,showing-dm,top-notices,cheat-sheet,cheat-sheet-beside,cheat-sheet-mine,cheat-sheet-party,live-first-reading,empty-pages,materials,failures}.spec.ts',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } },
    },
    {
      name: 'tablet',
      testIgnore:
        '**/{session-journal,identity,characters,character-sheet,inventory,equipment,secrets,shops,campaign-items,item-proposals,trades,combat,glossary,roster,bestiary,bestiary-official,encounter-builder,tabletop,map-fight,username,rest,library,account,network-budget,live-changes,list-scroll,overlay-back,level-up,table-screen,phone-map,dice,casting,security-headers,email-auth,offline-shell,account-help,admin,admin-ai,quests,chronicles-cover,chronicles-cast,chronicles-album,chronicles-map,chronicles-factions,chronicles-book,chronicles-blocks,chronicles-live-notes,chronicles-edit,treasury,market,reward,fixes,gold,campaign-content,pack-rules,pack-items,pack-classes,tarot-hand,spell-library,glossary-demo,content-choice,campaign-ready,pack-origins,pack-images,magic-items,quick-switcher,ai-import,ai-forge,media-fallback,ai-connections,table-join,starting-kit,dm-command-centre,news,table-search,chronicles-summary,chronicles-close,next-session-dm,next-session,notices,stash,stash-loot,loot-cart,stash-news,showing-player,showing-dm,top-notices,cheat-sheet,cheat-sheet-beside,cheat-sheet-mine,cheat-sheet-party,live-first-reading,empty-pages,materials,failures}.spec.ts',
      use: { ...devices['Desktop Chrome'], viewport: { width: 820, height: 1180 }, hasTouch: true },
    },
    {
      name: 'mobile',
      testIgnore:
        '**/{session-journal,identity,characters,character-sheet,inventory,equipment,secrets,shops,campaign-items,item-proposals,trades,combat,glossary,roster,bestiary,bestiary-official,encounter-builder,tabletop,map-fight,username,rest,library,account,network-budget,live-changes,list-scroll,overlay-back,level-up,table-screen,phone-map,dice,casting,security-headers,email-auth,offline-shell,account-help,admin,admin-ai,quests,chronicles-cover,chronicles-cast,chronicles-album,chronicles-map,chronicles-factions,chronicles-book,chronicles-blocks,chronicles-live-notes,chronicles-edit,treasury,market,reward,fixes,gold,campaign-content,pack-rules,pack-items,pack-classes,tarot-hand,spell-library,glossary-demo,content-choice,campaign-ready,pack-origins,pack-images,magic-items,quick-switcher,ai-import,ai-forge,media-fallback,ai-connections,table-join,starting-kit,dm-command-centre,news,table-search,chronicles-summary,chronicles-close,next-session-dm,next-session,notices,stash,stash-loot,loot-cart,stash-news,showing-player,showing-dm,top-notices,cheat-sheet,cheat-sheet-beside,cheat-sheet-mine,cheat-sheet-party,live-first-reading,empty-pages,materials,failures}.spec.ts',
      use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } },
    },
    // Rytta targets phones and tablets. Signed-in journeys run at 820px and 390px; the desktop
    // project keeps only the specs with laptop-specific layout assertions.
    ...[
      {
        name: 'identity-desktop',
        viewport: { width: 1440, height: 1000 },
        // Wide layouts (>= 992px, also landscape tablets): glossary side-by-side reader and the
        // full-width tabletop library and editor; the table screen sets its own 820/1280/1920 sizes.
        specs:
          'identity,combat,bestiary,encounter-builder,glossary,tabletop,map-fight,library,table-screen,quick-switcher,chronicles-map,chronicles-cover,dm-command-centre,next-session-dm,top-notices,cheat-sheet-beside,cheat-sheet-party',
      },
      {
        name: 'identity-tablet',
        viewport: { width: 820, height: 1180 },
        specs:
          'session-journal,identity,characters,character-sheet,inventory,equipment,secrets,shops,campaign-items,item-proposals,trades,combat,glossary,roster,bestiary,bestiary-official,encounter-builder,tabletop,map-fight,username,rest,library,legal,account,network-budget,live-changes,list-scroll,overlay-back,level-up,phone-map,dice,casting,email-auth,offline-shell,account-help,admin,admin-ai,quests,chronicles-cover,chronicles-cast,chronicles-album,chronicles-map,chronicles-factions,chronicles-book,chronicles-blocks,chronicles-live-notes,chronicles-edit,treasury,market,reward,fixes,gold,campaign-content,pack-rules,pack-items,pack-classes,tarot-hand,glossary-demo,content-choice,campaign-ready,pack-origins,pack-images,magic-items,quick-switcher,ai-import,ai-forge,media-fallback,ai-connections,table-join,starting-kit,dm-command-centre,news,table-search,chronicles-summary,chronicles-close,next-session-dm,next-session,notices,stash,stash-loot,loot-cart,stash-news,showing-player,showing-dm,top-notices,cheat-sheet,cheat-sheet-beside,cheat-sheet-mine,cheat-sheet-party,live-first-reading,empty-pages,materials,failures',
      },
      {
        name: 'identity-mobile',
        viewport: { width: 390, height: 844 },
        specs:
          'session-journal,identity,characters,character-sheet,inventory,equipment,secrets,shops,campaign-items,item-proposals,trades,combat,glossary,roster,bestiary,bestiary-official,encounter-builder,tabletop,map-fight,username,rest,library,legal,account,network-budget,live-changes,list-scroll,overlay-back,level-up,phone-map,dice,casting,email-auth,offline-shell,account-help,admin,admin-ai,quests,chronicles-cover,chronicles-cast,chronicles-album,chronicles-map,chronicles-factions,chronicles-book,chronicles-blocks,chronicles-live-notes,chronicles-edit,treasury,market,reward,fixes,gold,campaign-content,pack-rules,pack-items,pack-classes,tarot-hand,spell-library,glossary-demo,content-choice,campaign-ready,pack-origins,pack-images,magic-items,quick-switcher,ai-import,ai-forge,media-fallback,ai-connections,table-join,starting-kit,dm-command-centre,news,table-search,chronicles-summary,chronicles-close,next-session-dm,next-session,notices,stash,stash-loot,loot-cart,stash-news,showing-player,showing-dm,top-notices,cheat-sheet,cheat-sheet-mine,cheat-sheet-party,empty-pages,materials,failures',
      },
    ].map(({ name, viewport, specs }) => ({
      name,
      testMatch: `**/{${specs}}.spec.ts`,
      use: {
        ...devices['Desktop Chrome'],
        viewport,
        hasTouch: name !== 'identity-desktop',
        baseURL: 'http://127.0.0.1:4174/rytta-dnd-app/',
      },
    })),
    ...(hasWebkit
      ? [
          { name: 'webkit-tablet', viewport: { width: 820, height: 1180 } },
          { name: 'webkit-mobile', viewport: { width: 390, height: 844 } },
        ].map(({ name, viewport }) => ({
          name,
          testMatch: '**/{list-scroll,offline-shell}.spec.ts',
          // Of the offline shell only the parts that fail to load (RYT-259): WebKit remembers a
          // failed preload where Chromium asks again.
          grepInvert: /offline-shell\.spec\.ts (?!RYT-259 a part of the app)/,
          use: {
            ...devices['Desktop Safari'],
            viewport,
            baseURL: 'http://127.0.0.1:4174/rytta-dnd-app/',
          },
        }))
      : []),
  ],
})
