/** Bumped on every change of the view, so what reads it redraws. */
export type Switched = number

/** Whether the person opened a long prompt or code block. */
export type IsOpen = boolean

/** When a row was last copied, in milliseconds; 0 when it shows no tick. */
export type CopiedAt = number

/** How long the turn a reply closed took, and when it ended, in milliseconds. */
export type Ending = { durationMs: number; at: number } | null

/** Whether a reply shows this duration, so the line that closes the turn does not. */
export type IsShown = boolean

declare module 'claude-code' {
  interface PluginState {
    /**
     * `isOpen`, `copiedAt` and `ending` hold one value for each row or code block, by
     * its id, and `isShown` one for each duration in milliseconds.
     */
    'chat-view': {
      switched: Switched
      isOpen: StateFamily<IsOpen>
      copiedAt: StateFamily<CopiedAt>
      ending: StateFamily<Ending>
      isShown: StateFamily<IsShown>
    }
  }
}
