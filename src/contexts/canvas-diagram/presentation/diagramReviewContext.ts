import { createContext } from 'react'
import type { reviewImports } from '../application/diagramReview'

export const DiagramReviewContext = createContext<Parameters<typeof reviewImports>[2] | undefined>(
  undefined
)
