/** Bumped on every change of the view, so what reads it redraws. */
export type Switched = number

/** Whether the person opened a long prompt or code block. */
export type IsOpen = boolean

declare module 'claude-code' {
  interface PluginState {
    /** `isOpen` holds one value for each prompt and code block, by its row's id. */
    'chat-view': { switched: Switched; isOpen: StateFamily<IsOpen> }
  }
}
