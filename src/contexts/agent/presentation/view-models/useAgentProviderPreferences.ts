import { defaultAgentProviderPreferences } from '../../application/dto/AgentProviderPreferencesDefaults'
import { useCallback, useEffect, useRef, useState } from 'react'

import type { UpdateAgentProviderPreferencesCommand } from '../../application/use-cases/UpdateAgentProviderPreferencesUseCase'
import type { AgentProviderPreferencesSnapshot } from '../../domain/aggregates/AgentProviderPreferences'
import {
  agentProviderPreferenceStorageKey,
  readAgentProviderPreference
} from './agentProviderPreference'

const browserPreviewPreferences = defaultAgentProviderPreferences

export type AgentProviderPreferencesState =
  | { readonly preferences: AgentProviderPreferencesSnapshot; readonly status: 'ready' }
  | { readonly preferences: AgentProviderPreferencesSnapshot; readonly status: 'loading' }
  | { readonly preferences: AgentProviderPreferencesSnapshot; readonly status: 'unavailable' }

export function useAgentProviderPreferences() {
  const [state, setState] = useState<AgentProviderPreferencesState>(() => ({
    preferences: browserPreviewPreferences,
    status: window.cleancode ? 'loading' : 'unavailable'
  }))
  const generationRef = useRef(0)

  const confirmed = useRef(browserPreviewPreferences)
  const pending = useRef<Promise<void> | null>(null)

  const read = useCallback(async (): Promise<void> => {
    const api = window.cleancode
    const generation = ++generationRef.current
    if (!api) {
      setState({ preferences: browserPreviewPreferences, status: 'unavailable' })
      return
    }
    try {
      let preferences = await api.getAgentProviderPreferences()
      if (generation !== generationRef.current) return
      const legacyDefault = readAgentProviderPreference()
      if (preferences.defaultProviderId === null && legacyDefault) {
        try {
          preferences = await api.updateAgentProviderPreferences({
            defaultProviderId: legacyDefault
          })
        } catch {
          // A stale legacy Provider id should not block the settings surface.
        }
      }
      if (legacyDefault) {
        try {
          window.localStorage.removeItem(agentProviderPreferenceStorageKey)
        } catch {
          // Legacy storage cleanup is best effort.
        }
      }
      if (generation === generationRef.current) {
        confirmed.current = preferences
        setState({ preferences, status: 'ready' })
      }
    } catch {
      if (generation === generationRef.current) {
        setState({ preferences: confirmed.current, status: 'unavailable' })
      }
    }
  }, [])

  const refresh = useCallback(() => {
    if (pending.current) return pending.current
    const request = read().finally(() => {
      if (pending.current === request) pending.current = null
    })
    pending.current = request
    return request
  }, [read])

  const update = useCallback(
    async (command: UpdateAgentProviderPreferencesCommand): Promise<void> => {
      const api = window.cleancode
      if (!api) return
      const generation = ++generationRef.current
      pending.current = null
      setState((current) => ({
        preferences: {
          ...current.preferences,
          ...command,
          mcpToolCategories: {
            ...current.preferences.mcpToolCategories,
            ...command.mcpToolCategories
          },
          disabledProviderIds: [
            ...(command.disabledProviderIds ?? current.preferences.disabledProviderIds)
          ],
          providerOverrides: {
            ...(command.providerOverrides ?? current.preferences.providerOverrides)
          },
          version: 1
        },
        status: 'ready'
      }))
      try {
        const preferences = await api.updateAgentProviderPreferences(command)
        if (generation === generationRef.current) {
          confirmed.current = preferences
          setState({ preferences, status: 'ready' })
        }
      } catch (error) {
        if (generation === generationRef.current) await refresh()
        throw error
      }
    },
    [refresh]
  )

  useEffect(() => {
    void refresh()
    return () => {
      generationRef.current += 1
      pending.current = null
    }
  }, [refresh])

  return { refresh, state, update }
}
