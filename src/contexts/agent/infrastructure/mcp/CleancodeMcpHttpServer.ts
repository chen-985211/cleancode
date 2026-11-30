import {
  createServer,
  type IncomingMessage,
  type RequestListener,
  type Server,
  type ServerResponse
} from 'node:http'
import {
  isJsonContentType,
  isLegacyRequest,
  SUPPORTED_PROTOCOL_VERSIONS as legacyHandshakeVersions
} from '@modelcontextprotocol/server'
import {
  localhostHostValidation,
  localhostOriginValidation,
  toWebRequest
} from '@modelcontextprotocol/node'
import { createCleancodeModernMcpHandler } from './CleancodeModernMcpHandler'
import { randomBytes } from 'node:crypto'

import type {
  AgentMcpRegistration,
  AgentMcpServerPort,
  RegisteredAgentMcpSession
} from '../../application/ports/AgentMcpServerPort'
import { CleancodeAgentJsonRpcToolBridge } from '../rpc/CleancodeAgentJsonRpcToolBridge'

const maximumMcpRequestBodyBytes = 1_048_576
const validateHost = localhostHostValidation()
const validateOrigin = localhostOriginValidation()

export class CleancodeMcpHttpServer implements AgentMcpServerPort {
  private readonly sessions = new Map<string, RegisteredHttpMcpSession>()
  private listeningPromise: Promise<void> | null = null
  private server: Server | null = null

  constructor(
    private readonly createHttpServer: (requestListener: RequestListener) => Server = (
      requestListener
    ) => createServer(requestListener)
  ) {}

  async registerSession(session: RegisteredAgentMcpSession): Promise<AgentMcpRegistration> {
    await this.ensureListening()

    const bearerToken = createBearerToken()
    const bridge = new CleancodeAgentJsonRpcToolBridge({
      executeMcpTool: session.executeTool,
      configuration: session.configuration,
      onInitialized: () => {
        if (registeredSession.active) session.onInitialized?.()
      },
      projectDirectory: session.projectDirectory,
      sessionId: session.sessionId,
      workspaceId: session.workspaceId
    })
    const registeredSession: RegisteredHttpMcpSession = {
      active: true,
      requests: new Set(),
      streams: new Set(),
      clients: new Set(),
      bearerToken,
      bridge,
      modern: createCleancodeModernMcpHandler(bridge)
    }

    this.deactivateSession(session.sessionId)
    this.sessions.set(session.sessionId, registeredSession)

    return {
      bearerToken,
      updateConfiguration: (configuration) => {
        if (!registeredSession.active) return
        bridge.configuration = configuration
        registeredSession.modern.changed()
        for (const stream of registeredSession.streams) {
          stream.write(
            'event: message\ndata: {"jsonrpc":"2.0","method":"notifications/tools/list_changed"}\n\n'
          )
        }
      },
      dispose: () => this.deactivateRegistration(session.sessionId, registeredSession),
      url: `${this.baseUrl()}/mcp/${encodeURIComponent(session.sessionId)}`
    }
  }

  dispose(): void {
    for (const [id, session] of this.sessions) this.deactivateRegistration(id, session)
    this.server?.close()
    this.server = null
  }

  private ensureListening(): Promise<void> {
    if (this.server?.listening) {
      return Promise.resolve()
    }

    if (this.listeningPromise) {
      return this.listeningPromise
    }

    const server = this.createHttpServer((request, response) => {
      void this.handleRequest(request, response)
    })
    this.server = server

    const listeningPromise = this.startListening(server)
    this.listeningPromise = listeningPromise
    const clearListeningPromise = (): void => {
      if (this.listeningPromise === listeningPromise) {
        this.listeningPromise = null
      }
    }

    void listeningPromise.then(clearListeningPromise, clearListeningPromise)
    return listeningPromise
  }

  private async startListening(server: Server): Promise<void> {
    try {
      await new Promise<void>((resolve, reject) => {
        const stopWaitingForListenError = (): void => {
          server.off('error', handleListenError)
        }
        const handleListenError = (error: Error): void => {
          stopWaitingForListenError()
          reject(error)
        }
        const handleListening = (): void => {
          stopWaitingForListenError()
          resolve()
        }

        server.once('error', handleListenError)

        try {
          server.listen(0, '127.0.0.1', handleListening)
        } catch (error) {
          stopWaitingForListenError()
          reject(error)
        }
      })
    } catch (error) {
      if (this.server === server) {
        this.server = null
      }

      throw error
    }
  }

  private async handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (!validateHost(request, response) || !validateOrigin(request, response)) return
    const version = request.headers['mcp-protocol-version']
    const allowsSessionMethods =
      version === undefined ||
      (typeof version === 'string' && legacyHandshakeVersions.includes(version))
    const legacyStream =
      request.method === 'GET' && request.headers.accept?.includes('text/event-stream')
    const legacySessionRequest =
      allowsSessionMethods && (request.method === 'DELETE' || legacyStream)
    if (request.method !== 'POST' && !legacySessionRequest) {
      response.setHeader('Allow', allowsSessionMethods ? 'POST, GET, DELETE' : 'POST')
      writeJson(response, 405, { error: 'Method not allowed.' })
      return
    }

    try {
      const session = this.findSession(request.url ?? '')

      if (!session) {
        writeJson(response, 404, { error: 'MCP session not found.' })
        return
      }

      if (!isAuthorized(request, session.bearerToken)) {
        writeJson(response, 401, { error: 'Unauthorized.' })
        return
      }

      if (request.method === 'POST' && !isJsonContentType(request.headers['content-type'])) {
        writeJson(response, 415, { error: 'Expected application/json.' })
        return
      }
      const clientId = request.headers['mcp-session-id']
      if (
        clientId !== undefined &&
        (typeof clientId !== 'string' || !session.clients.has(clientId))
      ) {
        writeJson(response, 404, { error: 'MCP client session not found.' })
        return
      }
      if (request.method === 'DELETE') {
        if (!clientId) {
          writeJson(response, 400, { error: 'Expected MCP session ID.' })
          return
        }
        session.clients.delete(clientId)
        for (const stream of session.streams)
          if (stream.req.headers['mcp-session-id'] === clientId) stream.end()
        response.writeHead(200).end()
        return
      }
      if (request.method === 'GET') {
        response.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-store'
        })
        response.write(': connected\n\n')
        session.streams.add(response)
        response.once('close', () => session.streams.delete(response))
        return
      }
      const body = await readJsonBody(request)

      if (!isJsonRpcRequest(body)) {
        writeJson(response, 400, { error: 'Invalid JSON-RPC request.' })
        return
      }

      const legacy = await isLegacyRequest(await toWebRequest(request, body), body)
      if (!session.active) {
        writeJson(response, 404, { error: 'MCP session not found.' })
        return
      }

      if (!legacy) {
        await session.modern.serve(request, response, body)
        return
      }
      const controller = new AbortController()
      const abort = () => controller.abort()
      session.requests.add(controller)
      response.once('close', abort)
      let result
      try {
        if (response.destroyed) controller.abort()
        result = await session.bridge.handle(body, controller.signal)
      } finally {
        response.off('close', abort)
        session.requests.delete(controller)
      }
      if (response.destroyed) return

      if (result === null) {
        response.statusCode = 202
        response.end()
        return
      }

      if (body.method === 'initialize' && 'result' in result) {
        const id = createBearerToken()
        session.clients.add(id)
        response.setHeader('Mcp-Session-Id', id)
      }
      writeJson(response, 200, result)
    } catch (error) {
      if (error instanceof McpRequestBodyTooLargeError) {
        writeJson(response, 413, { error: 'MCP request body is too large.' })
        return
      }

      writeJson(response, 400, { error: 'Invalid MCP request.' })
    }
  }

  private findSession(url: string): RegisteredHttpMcpSession | null {
    const match = /^\/mcp\/([^/?#]+)/.exec(url)

    if (!match) {
      return null
    }

    return this.sessions.get(decodeURIComponent(match[1] ?? '')) ?? null
  }

  private baseUrl(): string {
    const address = this.server?.address()

    if (!address || typeof address === 'string') {
      throw new Error('MCP server is not listening.')
    }

    return `http://127.0.0.1:${address.port}`
  }

  private deactivateRegistration(sessionId: string, registration: RegisteredHttpMcpSession): void {
    registration.active = false
    for (const stream of registration.streams) stream.end()
    registration.streams.clear()
    void registration.modern.close()
    for (const controller of registration.requests) controller.abort()
    if (this.sessions.get(sessionId) === registration) this.sessions.delete(sessionId)
  }

  private deactivateSession(sessionId: string): void {
    const registration = this.sessions.get(sessionId)
    if (!registration) return
    this.deactivateRegistration(sessionId, registration)
  }
}

interface RegisteredHttpMcpSession {
  readonly requests: Set<AbortController>
  active: boolean
  readonly bearerToken: string
  readonly bridge: CleancodeAgentJsonRpcToolBridge
  readonly clients: Set<string>
  readonly streams: Set<ServerResponse>
  readonly modern: ReturnType<typeof createCleancodeModernMcpHandler>
}

function isAuthorized(request: IncomingMessage, bearerToken: string): boolean {
  return request.headers.authorization === `Bearer ${bearerToken}`
}

function readJsonBody(request: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let body = ''
    let bodyBytes = 0
    let isSettled = false

    request.setEncoding('utf8')
    request.on('data', (chunk) => {
      if (isSettled) return
      bodyBytes += Buffer.byteLength(chunk, 'utf8')
      if (bodyBytes > maximumMcpRequestBodyBytes) {
        isSettled = true
        reject(new McpRequestBodyTooLargeError())
        return
      }
      body += chunk
    })
    request.on('end', () => {
      if (isSettled) return
      isSettled = true
      try {
        resolve(JSON.parse(body))
      } catch (error) {
        reject(error)
      }
    })
    request.on('error', (error) => {
      if (isSettled) return
      isSettled = true
      reject(error)
    })
  })
}

class McpRequestBodyTooLargeError extends Error {}

function writeJson(response: ServerResponse, statusCode: number, body: unknown): void {
  response.statusCode = statusCode
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('Content-Type', 'application/json')
  response.end(JSON.stringify(body))
}

function createBearerToken(): string {
  return randomBytes(24).toString('base64url')
}

function isJsonRpcRequest(value: unknown): value is {
  readonly id?: number | string
  readonly jsonrpc: '2.0'
  readonly method: string
  readonly params?: unknown
} {
  return (
    isRecord(value) &&
    value.jsonrpc === '2.0' &&
    typeof value.method === 'string' &&
    (value.id === undefined || typeof value.id === 'number' || typeof value.id === 'string')
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
