import {
  defaultFollowQuickExecutionTarget,
  readCanvasQuickExecutionFollowPreference,
  writeCanvasQuickExecutionFollowPreference
} from '../../../src/presentation/app-shell/app-features/settings/canvasQuickExecutionFollowPreference'
import {
  defaultReduceCanvasVisualNoise,
  readCanvasVisualNoisePreference,
  writeCanvasVisualNoisePreference
} from '../../../src/presentation/app-shell/app-features/settings/canvasVisualNoisePreference'

const preferences = [
  {
    field: 'followQuickExecutionTarget',
    storageKey: 'cleancode.canvas-quick-execution-follow-preference',
    fallback: true,
    defaultValue: defaultFollowQuickExecutionTarget,
    read: readCanvasQuickExecutionFollowPreference,
    write: (value: boolean) =>
      writeCanvasQuickExecutionFollowPreference({ followQuickExecutionTarget: value })
  },
  {
    field: 'reduceVisualNoise',
    storageKey: 'cleancode.canvas-visual-noise-preference',
    fallback: false,
    defaultValue: defaultReduceCanvasVisualNoise,
    read: readCanvasVisualNoisePreference,
    write: (value: boolean) => writeCanvasVisualNoisePreference({ reduceVisualNoise: value })
  }
]

describe.each(preferences)(
  'canvas preference $field',
  ({ field, storageKey, fallback, defaultValue, read, write }) => {
    beforeEach(() => window.localStorage.removeItem(storageKey))
    afterEach(() => window.localStorage.removeItem(storageKey))

    it('falls back for missing, malformed, unsupported, and non-boolean preferences', () => {
      expect(defaultValue).toBe(fallback)
      expect(read()).toEqual({ [field]: fallback })
      for (const invalid of [
        '{broken',
        JSON.stringify({ [field]: !fallback, version: 2 }),
        JSON.stringify({ [field]: 'sometimes', version: 1 })
      ]) {
        window.localStorage.setItem(storageKey, invalid)
        expect(read(), invalid).toEqual({ [field]: fallback })
      }
    })

    it.each([true, false])('persists and restores %s', (value) => {
      write(value)
      expect(JSON.parse(window.localStorage.getItem(storageKey)!)).toEqual({
        [field]: value,
        version: 1
      })
      expect(read()).toEqual({ [field]: value })
    })
  }
)
