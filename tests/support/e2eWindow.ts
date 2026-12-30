import type { ElectronApplication } from 'playwright'
import { pollUntilState } from './e2ePolling'

type WindowSize = { readonly width: number; readonly height: number }

async function resizeOnce(resize: () => Promise<void>) {
  try {
    await resize()
  } catch (error) {
    // Windows can lose the evaluation response while resizing. Do not repeat
    // the mutation: require its native postcondition before proceeding.
    if (!(error instanceof Error) || !error.message.includes('Execution context was destroyed')) {
      throw error
    }
  }
}

export async function setElectronWindowSize(app: ElectronApplication, size: WindowSize) {
  await resizeOnce(() =>
    app.evaluate(({ BrowserWindow }, { width, height }) => {
      BrowserWindow.getAllWindows()[0]!.setSize(width, height)
    }, size)
  )
  await waitForElectronWindowSize(app, size)
}

export function waitForElectronWindowSize(app: ElectronApplication, size: WindowSize) {
  return pollUntilState({
    description: `Electron window size ${size.width}x${size.height}`,
    observe: () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getSize()),
    accept: ([width, height]) => width === size.width && height === size.height,
    retryObservationErrors: true,
    timeoutMs: 5000
  })
}

export async function setElectronContentSize(app: ElectronApplication, size: WindowSize) {
  await resizeOnce(() =>
    app.evaluate(({ BrowserWindow }, { width, height }) => {
      BrowserWindow.getAllWindows()[0]!.setContentSize(width, height)
    }, size)
  )
  await pollUntilState({
    description: `Electron content size ${size.width}x${size.height} or larger`,
    observe: () =>
      app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getContentSize()),
    // Windows may include extra native frame extent. These geometry scenarios
    // need this much real canvas space, and measure the resulting viewport.
    accept: ([width, height]) => width >= size.width && height >= size.height,
    retryObservationErrors: true,
    timeoutMs: 5000
  })
}
