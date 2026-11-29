export function createElectronTestEnvironment(
  baseEnvironment: NodeJS.ProcessEnv = process.env,
  overrides: NodeJS.ProcessEnv = {},
  platform: NodeJS.Platform = process.platform
): Record<string, string> {
  const environment = Object.fromEntries(
    Object.entries({ ...baseEnvironment, ...overrides }).filter(
      (entry): entry is [string, string] => entry[1] !== undefined
    )
  )
  for (const name of Object.keys(environment)) {
    if (name.toLowerCase() === 'electron_run_as_node') delete environment[name]
  }
  if (platform !== 'win32') return environment

  const path =
    readCaseInsensitiveEnvironmentValue(overrides, 'PATH') ??
    readCaseInsensitiveEnvironmentValue(baseEnvironment, 'PATH')
  for (const name of Object.keys(environment)) {
    if (name.toLowerCase() === 'path') delete environment[name]
  }
  if (path !== undefined) environment.Path = path

  return environment
}

function readCaseInsensitiveEnvironmentValue(
  environment: NodeJS.ProcessEnv,
  expectedName: string
): string | undefined {
  const name = Object.keys(environment).find(
    (candidate) => candidate.toLowerCase() === expectedName.toLowerCase()
  )

  return name ? environment[name] : undefined
}
