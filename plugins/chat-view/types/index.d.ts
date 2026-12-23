/** Bumped on every change of the view, so what reads it redraws. */
export type Switched = number

/** Whether the person opened a long prompt or code block. */
export type IsOpen = boolean

/** When a row was last copied, in milliseconds; 0 when it shows no tick. */
export type CopiedAt = number

declare module 'claude-code' {
  interface PluginState {
    /** `isOpen` and `copiedAt` hold one value for each row or code block, by its id. */
    'chat-view': { switched: Switched; isOpen: StateFamily<IsOpen>; copiedAt: StateFamily<CopiedAt> }
  }
}
