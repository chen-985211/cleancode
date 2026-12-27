import {
  providerVersion,
  newerProviderVersion
} from '../../../../src/contexts/agent/application/services/AgentProviderVersion'

it.each([
  ['codex-cli 0.180.0', '0.180.0'],
  ['2.1.80 (Claude Code)', '2.1.80'],
  ['Hermes Agent v1.1.1 (Python 3.12.1)', '1.1.1'],
  ['v1.2.3-beta.2+abc', '1.2.3-beta.2'],
  ['OpenClaw 2026.12.21 (abc)', '2026.12.21'],
  ['available', null],
  ['1.0', null],
  ['0.0.1798358444-gba1ebc', '0.0.1798358444-gba1ebc']
])('normalizes %s without showing raw CLI output', (input, expected) =>
  expect(providerVersion(input!)).toBe(expected)
)

it.each([
  ['1.2.9', '1.2.10', true],
  ['1.2.10', '1.2.9', false],
  ['1.2.3-beta.2', '1.2.3', true],
  ['1.2.3', '1.2.3-beta.1', false],
  ['1.2.3', '1.2.3', false],
  ['1.2.3-beta.2', '1.2.3-beta.11', true],
  ['0.0.1798358444-gba1ebc', '0.0.1798358445-gaaaaaa', true]
])('compares %s with %s', (current, latest, newer) =>
  expect(newerProviderVersion(current, latest)).toBe(newer)
)
