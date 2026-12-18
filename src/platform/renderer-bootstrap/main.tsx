import React from 'react'
import { createRoot } from 'react-dom/client'

import { DiagramReviewContext } from '../../contexts/canvas-diagram/presentation/diagramReviewContext'
import { readStaticImports } from '../../contexts/canvas-diagram/infrastructure/readStaticImports'
import { AppShellRoot } from '../../presentation/app-shell/shell/AppShellRoot'
import { applyInitialLocalePreference } from '../../presentation/i18n/localePreference'
import { applyInitialThemePreference } from '../../presentation/app-shell/app-features/settings/themePreference'
import './renderer.css'

applyInitialThemePreference()
applyInitialLocalePreference()

const rootElement = document.getElementById('root')

if (!rootElement) {
  throw new Error('Renderer root element was not found.')
}

createRoot(rootElement).render(
  <React.StrictMode>
    <DiagramReviewContext.Provider value={readStaticImports}>
      <AppShellRoot />
    </DiagramReviewContext.Provider>
  </React.StrictMode>
)
