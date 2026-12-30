// Readers and scanners can briefly deny access to a Windows state file.
// Retry only the individual read or atomic rename, inside the repository's write queue.
export async function withWindowsFileLockRetry<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await operation()
    } catch (error) {
      if (
        process.platform !== 'win32' ||
        attempt >= 5 ||
        !['EACCES', 'EBUSY', 'EPERM'].includes((error as NodeJS.ErrnoException | null)?.code ?? '')
      ) {
        throw error
      }
      await new Promise((resolve) => setTimeout(resolve, 10 * 2 ** attempt))
    }
  }
}
