import { create } from 'zustand'
import { emptyProject, totalDuration, type Project } from './project'

export type Panel = 'media' | 'transcript' | 'text' | 'captions' | 'look' | 'format' | 'audio' | 'transitions' | 'elements'

type State = {
  project: Project
  past: Project[]
  future: Project[]
  time: number
  playing: boolean
  selectedClip: string | null
  selectedText: string | null // a text, picture or blur box
  selectedCut: number | null // index of the clip whose incoming transition is being edited
  pxPerSec: number
  panel: Panel
  busy: { text: string; progress?: number } | null
  exporting: number | null // 0..1 while exporting
  commit: (fn: (p: Project) => Project) => void
  undo: () => void
  redo: () => void
  set: (s: Partial<Omit<State, 'commit' | 'undo' | 'redo' | 'set'>>) => void
}

export const useEditor = create<State>((set, get) => ({
  project: emptyProject(),
  past: [],
  future: [],
  time: 0,
  playing: false,
  selectedClip: null,
  selectedCut: null,
  selectedText: null,
  pxPerSec: 40,
  panel: 'media',
  busy: null,
  exporting: null,
  commit: (fn) => {
    const before = get().project
    const after = fn(before)
    if (after === before) return
    const T = totalDuration(after)
    set({
      project: after,
      past: [...get().past.slice(-80), before],
      future: [],
      time: Math.min(get().time, Math.max(0, T - 0.01)),
    })
  },
  undo: () => {
    const { past, project, future } = get()
    if (!past.length) return
    set({ project: past[past.length - 1], past: past.slice(0, -1), future: [project, ...future] })
  },
  redo: () => {
    const { past, project, future } = get()
    if (!future.length) return
    set({ project: future[0], future: future.slice(1), past: [...past, project] })
  },
  set: (s) => set(s as any),
}))

export const ed = () => useEditor.getState()
