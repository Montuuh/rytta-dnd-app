import { describe, expect, it } from 'vitest'
import { databaseSchema, testProject } from './database-environment'

const production = 'https://aaaaaaaaaaaaaaaaaaaa.supabase.co'

describe('database environment isolation', () => {
  it('pins development and loopback preview to PRE when the backend is production', () => {
    for (const backend of [production, `${production}/`]) {
      for (const hostname of ['localhost', 'LOCALHOST', '127.0.0.1', '::1', '[::1]'])
        expect(databaseSchema({ development: false, hostname, backend })).toBe('pre')
      expect(databaseSchema({ development: true, hostname: '192.168.1.5', backend })).toBe('pre')
    }
  })
  it('takes any backend it does not know for production', () => {
    for (const backend of [
      undefined,
      '',
      'https://api.example.com',
      `${testProject}.example.com`,
      `${production}/?${testProject}`,
    ])
      expect(databaseSchema({ development: true, hostname: 'localhost', backend })).toBe('pre')
  })
  it('uses the tables of the test project itself, which is never production', () => {
    for (const backend of [testProject, `${testProject}/`])
      expect(databaseSchema({ development: true, hostname: 'localhost', backend })).toBe('public')
  })
  it('keeps production hosts on public without suffix or prefix matching', () => {
    for (const hostname of [
      'montuuh.github.io',
      'rytta.example.com',
      'localhost.example.com',
      'notlocalhost',
    ])
      expect(databaseSchema({ development: false, hostname, backend: production })).toBe('public')
  })
})
