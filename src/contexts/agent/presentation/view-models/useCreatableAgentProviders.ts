import { useCallback, useEffect, useRef, useState } from 'react'

import type { CreatableAgentProviderSnapshot } from '../../application/dto/AgentProviderDiscoverySnapshot'

export type CreatableAgentProvidersState =
  | {
      readonly status: 'loading' | 'ready'
      readonly providers: readonly CreatableAgentProviderSnapshot[]
    }
  | { readonly status: 'error'; readonly providers: readonly [] }

export function useCreatableAgentProviders() {
  const [state, setState] = useState<CreatableAgentProvidersState>(() =>
    window.cleancode ? { providers: [], status: 'loading' } : { providers: [], status: 'ready' }
  )
  const generationRef = useRef(0)
  const installedIds = useRef(new Set<string>())

  const refresh = useCallback(async (force = true): Promise<void> => {
    const discover = window.cleancode?.discoverCreatableAgentProviders
    const generation = ++generationRef.current
    if (!discover) {
      setState({ providers: [], status: 'ready' })
      return
    }
    setState((current) =>
      current.status === 'ready' && !force
        ? current
        : { providers: current.providers, status: 'loading' }
    )
    try {
      const providers = await discover(force ? { refresh: true } : undefined)
      if (generation !== generationRef.current) return
      installedIds.current = new Set(providers.map(({ descriptor }) => descriptor.id))
      setState({ providers, status: 'ready' })
    } catch {
      if (generation === generationRef.current) setState({ providers: [], status: 'error' })
    }
  }, [])

  useEffect(() => {
    void refresh(false)
    const unsubscribe = window.cleancode?.onAgentMaintenanceChanged?.((snapshot) => {
      // The first settings check can already differ from startup discovery. Track local
      // availability immediately so version and progress events don't trigger more lookups.
      const known = installedIds.current
      let changed = Boolean(snapshot.changedProviderId)
      for (const { providerId, status } of snapshot.items) {
        if (status === 'checking' || known.has(providerId) === (status === 'installed')) continue
        if (status === 'installed') known.add(providerId)
        else known.delete(providerId)
        changed = true
      }
      if (changed) void refresh(false)
    })
    return () => {
      unsubscribe?.()
      generationRef.current += 1
    }
  }, [refresh])

  return { refresh, state }
}
