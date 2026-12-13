import fragmentSource from './quickExecutionBlackHole.frag?raw'

// One oversized triangle covers the canvas without vertex buffers or a diagonal seam.
const vertexSource = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

export function createBlackHoleRenderer(canvas: HTMLCanvasElement, onReady: () => void) {
  // Supersample the thin orbit on low-density displays, with a bounded pixel budget.
  const density = Math.min(4, Math.max(2, window.devicePixelRatio * 2))
  canvas.width = Math.round(canvas.clientWidth * density)
  canvas.height = Math.round(canvas.clientHeight * density)
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    depth: false,
    powerPreference: 'low-power'
  })
  if (!gl) return null

  const parallel = gl.getExtension('KHR_parallel_shader_compile')
  const program = gl.createProgram()
  let disposed = false
  const dispose = () => {
    if (disposed || gl.isContextLost()) return
    disposed = true
    gl.useProgram(null)
    gl.deleteProgram(program)
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
  if (!program) {
    dispose()
    return null
  }

  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertexSource],
    [gl.FRAGMENT_SHADER, fragmentSource]
  ] as const) {
    const shader = gl.createShader(type)
    if (!shader) {
      dispose()
      return null
    }
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)

  let motion: WebGLUniformLocation | null = null
  return {
    draw(time: number, capture: number): boolean {
      if (!motion) {
        // Reading LINK_STATUS too early can stall the first drag during compilation.
        if (parallel && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR))
          return true
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
          dispose()
          return false
        }
        gl.useProgram(program)
        gl.uniform2f(
          gl.getUniformLocation(program, 'resolution'),
          gl.drawingBufferWidth,
          gl.drawingBufferHeight
        )
        motion = gl.getUniformLocation(program, 'motion')
        onReady()
      }
      gl.uniform2f(motion, time, capture)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      return true
    },
    dispose
  }
}
