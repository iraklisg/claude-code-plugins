/** Whether the person opened a long prompt or code block. */
export type IsOpen = boolean

declare module 'claude-code' {
  interface PluginState {
    /** `isOpen` holds one value for each prompt and code block, by its row's id. */
    'chat-view': { isOpen: StateFamily<IsOpen> }
  }
}
