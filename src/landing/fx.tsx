import { motion, useMotionValue, useSpring } from 'motion/react'
import { useEffect, useRef } from 'react'

/** Button that leans toward the cursor. */
export function Magnetic({ children, className = '', onClick, strength = 0.3 }: { children: React.ReactNode; className?: string; onClick?: () => void; strength?: number }) {
  const ref = useRef<HTMLButtonElement>(null)
  const x = useSpring(useMotionValue(0), { stiffness: 220, damping: 16 })
  const y = useSpring(useMotionValue(0), { stiffness: 220, damping: 16 })
  return (
    <motion.button
      ref={ref}
      style={{ x, y }}
      onClick={onClick}
      onPointerMove={(e) => {
        const r = ref.current!.getBoundingClientRect()
        x.set((e.clientX - r.left - r.width / 2) * strength)
        y.set((e.clientY - r.top - r.height / 2) * strength)
      }}
      onPointerLeave={() => {
        x.set(0)
        y.set(0)
      }}
      whileTap={{ scale: 0.97 }}
      className={className}
    >
      {children}
    </motion.button>
  )
}

/** Card with a soft light that follows the cursor. */
export function Spotlight({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  return (
    <div
      ref={ref}
      onPointerMove={(e) => {
        const r = ref.current!.getBoundingClientRect()
        ref.current!.style.setProperty('--mx', `${e.clientX - r.left}px`)
        ref.current!.style.setProperty('--my', `${e.clientY - r.top}px`)
      }}
      className={`group relative overflow-hidden ${className}`}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
        style={{ background: 'radial-gradient(420px circle at var(--mx) var(--my), rgba(11,11,12,0.05), transparent 60%)' }}
      />
      {children}
    </div>
  )
}

export function Reveal({ children, delay = 0, className = '', y = 24 }: { children: React.ReactNode; delay?: number; className?: string; y?: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-80px' }}
      transition={{ duration: 0.8, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  )
}

/** Hero backdrop: a halftone dot field that swells under the cursor and drifts like a waveform. */
export function DotField({ className = '' }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = ref.current!
    const gl = cv.getContext('webgl', { premultipliedAlpha: false, antialias: true })
    if (!gl) return
    const vs = `attribute vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }`
    const fs = `
      precision highp float;
      uniform vec2 res; uniform float t; uniform vec2 m; uniform float dpr;
      void main(){
        vec2 uv = gl_FragCoord.xy;
        float cell = 14.0 * dpr;
        vec2 id = floor(uv / cell);
        vec2 c = (id + 0.5) * cell;
        vec2 n = c / res;
        float wave = sin(n.x * 9.0 + t * 0.6) * 0.5 + sin(n.x * 23.0 - t * 0.9 + n.y * 4.0) * 0.25;
        float band = smoothstep(0.42, 0.0, abs(n.y - 0.38 - wave * 0.09));
        float md = distance(c, m * dpr) / (220.0 * dpr);
        float hover = smoothstep(1.0, 0.0, md);
        float r = cell * (0.06 + 0.2 * band + 0.18 * hover);
        float d = distance(uv, c);
        float a = smoothstep(r, r - 1.2 * dpr, d);
        float fade = smoothstep(0.0, 0.35, n.y) * smoothstep(1.0, 0.65, n.y);
        vec3 ink = mix(vec3(0.043,0.043,0.047), vec3(1.0,0.353,0.122), hover * 0.85);
        gl_FragColor = vec4(ink, a * (0.10 + 0.22 * band + 0.4 * hover) * fade);
      }`
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      return s
    }
    const prog = gl.createProgram()!
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs))
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs))
    gl.linkProgram(prog)
    gl.useProgram(prog)
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(prog, 'p')
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    const uRes = gl.getUniformLocation(prog, 'res')
    const uT = gl.getUniformLocation(prog, 't')
    const uM = gl.getUniformLocation(prog, 'm')
    const uD = gl.getUniformLocation(prog, 'dpr')
    const mouse = { x: -9999, y: -9999, tx: -9999, ty: -9999 }
    const onMove = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect()
      mouse.tx = e.clientX - r.left
      mouse.ty = r.height - (e.clientY - r.top)
      if (mouse.x < -999) (mouse.x = mouse.tx), (mouse.y = mouse.ty)
    }
    window.addEventListener('pointermove', onMove)
    let raf = 0
    let visible = true
    const io = new IntersectionObserver(([en]) => (visible = en.isIntersecting))
    io.observe(cv)
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    const t0 = performance.now()
    const frame = () => {
      raf = requestAnimationFrame(frame)
      if (!visible) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = Math.floor(cv.clientWidth * dpr)
      const h = Math.floor(cv.clientHeight * dpr)
      if (cv.width !== w || cv.height !== h) {
        cv.width = w
        cv.height = h
        gl.viewport(0, 0, w, h)
      }
      mouse.x += (mouse.tx - mouse.x) * 0.08
      mouse.y += (mouse.ty - mouse.y) * 0.08
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.uniform2f(uRes, w, h)
      gl.uniform1f(uT, reduce ? 0 : (performance.now() - t0) / 1000)
      gl.uniform2f(uM, mouse.x, mouse.y)
      gl.uniform1f(uD, dpr)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    frame()
    return () => {
      cancelAnimationFrame(raf)
      io.disconnect()
      window.removeEventListener('pointermove', onMove)
    }
  }, [])
  return <canvas ref={ref} className={className} />
}
