import { useCallback, useEffect, useMemo, useState } from 'react'

import type {
  AgentMaintenanceCommand,
  AgentMaintenanceSnapshot
} from '../../application/dto/AgentMaintenance'

export function useAgentMaintenance(ready: boolean) {
  const [snapshot, setSnapshot] = useState<AgentMaintenanceSnapshot>({ revision: -1, items: [] })
  const [failed, setFailed] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const accept = useCallback((next: AgentMaintenanceSnapshot) => {
    setSnapshot((prev) => (next.revision > prev.revision ? next : prev))
  }, [])
  const send = useCallback(
    async (command: AgentMaintenanceCommand) => {
      if (command.type === 'refresh') setRefreshing(true)
      try {
        const next = await window.cleancode!.manageAgentProviders(command)
        accept(next)
        setFailed(false)
      } catch {
        setFailed(true)
      } finally {
        if (command.type === 'refresh') setRefreshing(false)
      }
    },
    [accept]
  )

  useEffect(() => {
    if (!ready) return
    const unsubscribe = window.cleancode?.onAgentMaintenanceChanged?.(accept)
    void send({ type: 'check' })
    return unsubscribe
  }, [ready, send, accept])

  const items = useMemo(
    () => new Map(snapshot.items.map((item) => [item.providerId, item])),
    [snapshot]
  )
  const updates = snapshot.items
    .filter((item) => item.phase === 'idle' && item.action === 'update')
    .map((item) => item.providerId)
  const checking = snapshot.items.some((item) => item.phase === 'checking')
  return { items, updates, send, failed, refreshing, checking }
}
