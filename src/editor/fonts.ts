// Fonts for text and captions. Google Fonts, loaded on demand; the canvas redraws when one arrives.
import { FONT } from './render'

export type FontDef = { id: string; name: string; family: string; weight: number; kind: 'sans' | 'display' | 'serif' | 'script' | 'mono' | 'fun' }

export const FONTS: FontDef[] = [
  { id: 'system', name: 'System', family: '', weight: 850, kind: 'sans' },
  { id: 'inter', name: 'Inter', family: 'Inter', weight: 800, kind: 'sans' },
  { id: 'montserrat', name: 'Montserrat', family: 'Montserrat', weight: 900, kind: 'sans' },
  { id: 'poppins', name: 'Poppins', family: 'Poppins', weight: 800, kind: 'sans' },
  { id: 'space-grotesk', name: 'Space Grotesk', family: 'Space Grotesk', weight: 700, kind: 'sans' },
  { id: 'anton', name: 'Anton', family: 'Anton', weight: 400, kind: 'display' },
  { id: 'bebas', name: 'Bebas Neue', family: 'Bebas Neue', weight: 400, kind: 'display' },
  { id: 'oswald', name: 'Oswald', family: 'Oswald', weight: 700, kind: 'display' },
  { id: 'archivo-black', name: 'Archivo Black', family: 'Archivo Black', weight: 400, kind: 'display' },
  { id: 'bangers', name: 'Bangers', family: 'Bangers', weight: 400, kind: 'fun' },
  { id: 'luckiest', name: 'Luckiest Guy', family: 'Luckiest Guy', weight: 400, kind: 'fun' },
  { id: 'press-start', name: 'Press Start', family: 'Press Start 2P', weight: 400, kind: 'fun' },
  { id: 'playfair', name: 'Playfair', family: 'Playfair Display', weight: 800, kind: 'serif' },
  { id: 'dm-serif', name: 'DM Serif', family: 'DM Serif Display', weight: 400, kind: 'serif' },
  { id: 'permanent-marker', name: 'Marker', family: 'Permanent Marker', weight: 400, kind: 'script' },
  { id: 'caveat', name: 'Caveat', family: 'Caveat', weight: 700, kind: 'script' },
  { id: 'pacifico', name: 'Pacifico', family: 'Pacifico', weight: 400, kind: 'script' },
  { id: 'roboto-mono', name: 'Mono', family: 'Roboto Mono', weight: 700, kind: 'mono' },
]

const byId = new Map(FONTS.map((f) => [f.id, f]))
export const fontDef = (id?: string) => byId.get(id ?? 'system') ?? FONTS[0]

/** Font id from what the assistant or a person typed ("Bebas", "anton", "Playfair Display"). */
export function findFont(name: unknown): string | undefined {
  if (typeof name !== 'string' || !name.trim()) return undefined
  const n = name.toLowerCase().replace(/[^a-z0-9]/g, '')
  const f = FONTS.find((x) => x.id.replace(/-/g, '') === n || x.name.toLowerCase().replace(/[^a-z0-9]/g, '') === n || x.family.toLowerCase().replace(/[^a-z0-9]/g, '') === n)
    ?? FONTS.find((x) => n.length >= 3 && (x.family.toLowerCase().replace(/[^a-z0-9]/g, '').startsWith(n) || x.name.toLowerCase().replace(/[^a-z0-9]/g, '').startsWith(n)))
  return f?.id
}

// one stylesheet with every family (each font file only downloads when first used)
if (typeof document !== 'undefined' && !document.getElementById('tc-fonts')) {
  const fam = FONTS.filter((f) => f.family).map((f) => `family=${f.family.replace(/ /g, '+')}:wght@${f.weight}`)
  const link = document.createElement('link')
  link.id = 'tc-fonts'
  link.rel = 'stylesheet'
  link.href = `https://fonts.googleapis.com/css2?${fam.join('&')}&display=block`
  document.head.appendChild(link)
}

let onLoaded: () => void = () => {}
export const whenFontLoads = (fn: () => void) => (onLoaded = fn)
const asked = new Set<string>()

/** The canvas font string; starts the download the first time and redraws when it is ready. */
export function fontCss(id: string | undefined, size: number, weight?: number) {
  const f = fontDef(id)
  if (!f.family) return `${weight ?? f.weight} ${size}px ${FONT}`
  const css = `${f.weight} ${size}px "${f.family}", ${FONT}`
  if (!asked.has(f.id)) {
    asked.add(f.id)
    document.fonts.load(`${f.weight} 40px "${f.family}"`).then(() => onLoaded(), () => {})
  }
  return css
}

/** Wait for every font the edit uses (before export). */
export async function loadFonts(ids: (string | undefined)[]) {
  await Promise.all(
    [...new Set(ids)].map((id) => {
      const f = fontDef(id)
      return f.family ? document.fonts.load(`${f.weight} 40px "${f.family}"`).catch(() => {}) : null
    }),
  )
}
