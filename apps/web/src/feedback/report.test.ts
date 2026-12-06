import { describe, expect, test } from 'vitest'
import { agentPrompt, CONTRIBUTING_URL, routeForIssue } from './report.ts'

describe('the page in a prompt for a coding agent', () => {
  test('keeps the place in the app', () => {
    expect(routeForIssue('/#calls/done')).toBe('/#calls/done')
    expect(routeForIssue('/#workspace/recordings')).toBe('/#workspace/recordings')
    expect(routeForIssue('/')).toBe('/')
  })

  test("drops the record's id and the search", () => {
    expect(routeForIssue('/#call/0b6f3c1e-8a52-4d1e-9f3b-2c7a1e5d9b40')).toBe('/#call/<id>')
    expect(routeForIssue('/#contacts/ct_4Kx9pQ2mZ7rT1vB8')).toBe('/#contacts/<id>')
    expect(routeForIssue('/#calls/member/Xy81bQ4oPz2LmN0k?q=leak')).toBe('/#calls/member/<id>')
    expect(routeForIssue('/#assistant/a1b2c3d4e5f6a7b8/hours')).toBe('/#assistant/<id>/hours')
  })
})

describe('the prompt for a coding agent', () => {
  const bug = agentPrompt('bug', '/#call/0b6f3c1e-8a52-4d1e-9f3b-2c7a1e5d9b40', '2026.12.06-a00f504')

  test('points to the contribution guide, the existing issues, the template and a pull request', () => {
    expect(bug).toContain(CONTRIBUTING_URL)
    expect(bug).toContain('Search the existing issues')
    expect(bug).toContain('(Bug report)')
    expect(bug).toContain('pull request')
    expect(agentPrompt('feature', '/#calls', 'dev')).toContain('(Feature request)')
  })

  test('carries the route and the version, no id', () => {
    expect(bug).toContain('Page: /#call/<id>\n')
    expect(bug).toContain('App version: 2026.12.06-a00f504\n')
    expect(bug).not.toContain('0b6f3c1e')
  })
})
