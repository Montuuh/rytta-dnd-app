import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { testProject } from '../../src/shared/lib/database-environment.ts'

// RYT-116 (ADR 086): every migration reaches the test project before production.
const workflow = readFileSync('.github/workflows/test-database.yml', 'utf8')
const script = (name: string) => readFileSync(`scripts/test-database/${name}`, 'utf8')
const registry = JSON.parse(readFileSync('supabase/environments.json', 'utf8')) as {
  projectRef: string
  testProjectRef: string
}

describe('the test project', () => {
  it('is not production, and the application knows it by the address of the registry', () => {
    expect(registry.testProjectRef).toMatch(/^[a-z]{20}$/)
    expect(registry.testProjectRef).not.toBe(registry.projectRef)
    expect(testProject).toBe(`https://${registry.testProjectRef}.supabase.co`)
  })

  it('gets no key that can write to production, and only actions and tools of a fixed version', () => {
    expect([...new Set(workflow.match(/secrets\.\w+/g))]).toEqual(['secrets.STAGING_DB_URL'])
    expect(workflow).not.toContain('pull_request')
    for (const [, version] of workflow.matchAll(/uses: \S+@(\S+)/g))
      expect(version).toMatch(/^[0-9a-f]{40}$/)
    expect(workflow).toMatch(/POSTGRES: postgres@sha256:[0-9a-f]{64}/)
    expect(workflow).toMatch(/CLI_SHA256: [0-9a-f]{64}/)
  })

  it('refuses production by its address and by PRE before anything is written', () => {
    expect(workflow.indexOf("STAGING_DB_URL is production's")).toBeLessThan(
      workflow.indexOf('scripts/test-database/migrate.sh "$TEST_DB_URL"'),
    )
    const migrate = script('migrate.sh')
    const refused = migrate.indexOf("to_regnamespace('pre') is null")
    expect(refused).toBeGreaterThan(-1)
    expect(refused).toBeLessThan(migrate.indexOf('defaults.sql'))
    expect(refused).toBeLessThan(migrate.indexOf('create schema'))
  })

  it('replays from nothing first, and records each migration in its own transaction', () => {
    expect(workflow.indexOf('Replay every migration from nothing')).toBeLessThan(
      workflow.indexOf('Apply what the test project lacks'),
    )
    expect(script('migrate.sh')).toMatch(
      /--single-transaction[\s\S]*-f "\$file" -f "\$here\/own-functions\.sql" -f "\$here\/record\.sql"/,
    )
  })

  it('can tell migrations apart by name, which is how hosted history is compared', () => {
    const names = readdirSync('supabase/migrations').map((file) => file.replace(/^\d+_/, ''))
    expect(new Set(names).size).toBe(names.length)
  })
})
