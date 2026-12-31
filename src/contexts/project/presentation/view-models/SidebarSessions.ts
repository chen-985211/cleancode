import type { ReactNode } from 'react'

export interface SidebarSession {
  readonly key: string
  readonly projectId: string
  readonly workspaceId: string
  readonly name: string
  readonly icon: ReactNode
  readonly providerName: string
  readonly order: number
  readonly current: boolean
  readonly open: () => void
}

export interface SidebarSessions {
  readonly items: readonly SidebarSession[]
  readonly completedKeys?: readonly string[]
  readonly loading: boolean
  readonly failed: boolean
  readonly retry: () => void
}
