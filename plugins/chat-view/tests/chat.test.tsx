import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

const row = (text: string, kind: 'composer' | 'task-notification' = 'composer', isExpanded = false) =>
  ({
    plugin: 'chat-view',
    component: 'UserMessage',
    requestId: 'message-1',
    props: { text, origin: { kind }, isExpanded },
  }) as const

// Stands in for the engine's own drawing of the row.
function engine(on: On) {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
}

test('the icon copies the whole prompt, past what the card draws', async ($, on) => {
  mock.clock(on)
  mock.store(on, { view: 'chat' })
  engine(on)
  const copied: string[] = []
  const toasts: string[] = []
  on('ui.copy', (_, e) => {
    copied.push(e.text)
    return { value: { isCopied: true } }
  })
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  const text = `first line\n${'x'.repeat(20_000)}\nlast line`

  const ui = await $.ui.mount({ ...row(text), surface: 'terminal' })
  const drawn = await ui.find({ type: 'Text', text: /first line/ })
  expect(drawn?.text).not.toContain('last line')
  await ui.press({ key: 'copy' })

  expect(copied).toEqual([text])
  expect(toasts).toEqual([])
  await ui.unmount()
})

test("a paste is drawn and copied without Claude Code's tags", async ($, on) => {
  mock.clock(on)
  mock.store(on, { view: 'chat' })
  engine(on)
  const copied: string[] = []
  on('ui.copy', (_, e) => {
    copied.push(e.text)
    return { value: { isCopied: true } }
  })
  on('ui.toast', () => ({ value: undefined }))
  const text = 'Look:\n<pasted_content id="97c4">\n  one\n  two\n</pasted_content id="97c4">\nthanks'

  const ui = await $.ui.mount({ ...row(text), surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /Look/ }))?.text).toBe('Look:\n  one\n  two\nthanks')
  await ui.press({ key: 'copy' })

  expect(copied).toEqual(['Look:\n  one\n  two\nthanks'])
  await ui.unmount()
})

test('a prompt that is only a paste starts at its first line, indent kept', async ($, on) => {
  mock.store(on, { view: 'chat' })
  engine(on)
  const text = '\n\n<pasted_content id="97c4">\n  one\n  two\n</pasted_content id="97c4">\n'
  const ui = await $.ui.mount({ ...row(text), surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /one/ }))?.text).toBe('  one\n  two')
  await ui.unmount()
})

test('a copy shows a tick for a moment, and a second copy starts it over', async ($, on) => {
  mock.store(on, { view: 'chat' })
  const clock = mock.clock(on, { now: 1_000 })
  engine(on)
  clipboard(on)
  for (const mount of [{ ...row('hello'), surface: 'terminal' } as const, reply('hi'), code('x = 1')]) {
    const ui = await $.ui.mount(mount)
    const icon = async () => (await ui.find({ key: 'copy' }))?.text?.trim()
    expect(await icon()).toBe('\uf0c5')

    await ui.press({ key: 'copy' })
    expect(await icon()).toBe('\uf00c')
    expect((await ui.find({ type: 'Text', text: /\uf00c/ }))?.props?.backgroundColor).toBe('text')
    await clock.advance(1_500)
    await ui.press({ key: 'copy' })
    await clock.advance(1_500)
    expect(await icon()).toBe('\uf00c')
    await clock.advance(500)
    expect(await icon()).toBe('\uf0c5')
    await ui.unmount()
  }
})

test('a copy that fails says so', async ($, on) => {
  mock.store(on, { view: 'chat' })
  engine(on)
  const toasts: string[] = []
  on('ui.copy', () => ({ value: { isCopied: false, reason: 'no-clipboard' } }))
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })

  const ui = await $.ui.mount({ ...row('hello'), surface: 'terminal' })
  await ui.press({ key: 'copy' })

  expect(toasts).toEqual(['Could not copy the prompt'])
  expect((await ui.find({ key: 'copy' }))?.text?.trim()).toBe('\uf0c5')
  await ui.unmount()
})

test('the expanded transcript draws a long prompt whole', async ($, on) => {
  mock.store(on, { view: 'chat' })
  engine(on)
  const ui = await $.ui.mount({ ...row(`${'x'.repeat(20_000)} end`, 'composer', true), surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /end$/ }))?.text).toContain('end')
  await ui.unmount()
})

test("other senders' rows and other surfaces keep the engine's drawing", async ($, on) => {
  mock.store(on, { view: 'chat' })
  engine(on)
  for (const mount of [
    { ...row('done', 'task-notification'), surface: 'terminal' },
    { ...row('hello'), surface: 'desktop' },
  ] as const) {
    const ui = await $.ui.mount(mount)
    expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
    await ui.unmount()
  }
})

function clipboard(on: On) {
  const copied: string[] = []
  const toasts: string[] = []
  on('ui.copy', (_, e) => {
    copied.push(e.text)
    return { value: { isCopied: true } }
  })
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  return { copied, toasts }
}

const reply = (text: string, more: { isSummary?: true } = {}) =>
  ({
    plugin: 'chat-view',
    component: 'AssistantMessage',
    requestId: 'message-2',
    props: { text, isFirstOfReply: true, ...more },
    surface: 'terminal',
  }) as const

const code = (source: string, isClosed = true) =>
  ({
    plugin: 'chat-view',
    component: 'CodeBlock',
    requestId: 'code-1',
    props: { language: 'python', source, isClosed },
    surface: 'terminal',
  }) as const

test('a reply keeps its drawing and copies as markdown', async ($, on) => {
  mock.clock(on)
  mock.store(on, { view: 'chat' })
  engine(on)
  const { copied, toasts } = clipboard(on)
  const ui = await $.ui.mount(reply('**Hi** there'))
  expect((await ui.find({ type: 'Text', text: /engine/ }))?.text).toBe('engine')
  await ui.press({ key: 'copy' })
  expect(copied).toEqual(['**Hi** there'])
  expect(toasts).toEqual([])
  await ui.unmount()
})

test('a reply opens with no bullet in the chat view alone', async ($, on) => {
  const bullets: boolean[] = []
  on('ui.render', { component: 'AssistantMessage' }, ($, e) => {
    bullets.push(e.props.isFirstOfReply)
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  mock.store(on, { view: 'chat' })
  for (const mount of [reply('hi'), { ...reply('hi'), surface: 'desktop' } as const]) {
    const ui = await $.ui.mount(mount)
    await ui.unmount()
  }
  expect(bullets).toEqual([false, true])
})

test('a summary, and a reply another plugin hides, get no button', async ($, on) => {
  mock.store(on, { view: 'chat' })
  on('ui.render', ($, e) => {
    const { Box } = $.ui.resolve(e)
    return <Box display="none" />
  })
  for (const mount of [reply('hidden'), reply('summary', { isSummary: true })]) {
    const ui = await $.ui.mount(mount)
    expect(await ui.find({ type: 'Button' })).toBeUndefined()
    await ui.unmount()
  }
})

test('a closed code block is a card that copies its source', async ($, on) => {
  mock.clock(on)
  mock.store(on, { view: 'chat' })
  engine(on)
  const { copied, toasts } = clipboard(on)
  const source = 'def f():\n    return 1'
  const ui = await $.ui.mount(code(source))
  await ui.press({ key: 'copy' })
  expect(copied).toEqual([source])
  expect(toasts).toEqual([])
  await ui.unmount()
})

test("an open code block keeps the engine's streaming", async ($, on) => {
  mock.store(on, { view: 'chat' })
  engine(on)
  const ui = await $.ui.mount(code('', false))
  expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
  await ui.unmount()
})

test('a long prompt folds, opens and folds again, and always copies whole', async ($, on) => {
  mock.clock(on)
  mock.store(on, { view: 'chat' })
  engine(on)
  const { copied } = clipboard(on)
  const text = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n')
  const ui = await $.ui.mount({ ...row(text), surface: 'terminal' })
  expect((await ui.find({ key: 'fold' }))?.text).toBe('Show more (30 lines)')
  await ui.press({ key: 'copy' })
  await ui.press({ key: 'fold' })
  expect((await ui.find({ key: 'fold' }))?.text).toBe('Show less')
  await ui.press({ key: 'fold' })
  expect((await ui.find({ key: 'fold' }))?.text).toBe('Show more (30 lines)')
  expect(copied).toEqual([text])
  await ui.unmount()
})

test('a prompt sits on the right, and on the left in a wide terminal', async ($, on) => {
  mock.store(on, { view: 'chat' })
  engine(on)
  for (const [columns, direction] of [
    [159, 'row'],
    [160, 'row-reverse'],
  ] as const) {
    const ui = await $.ui.mount({ ...row('hello'), surface: 'terminal', viewport: { columns, rows: 40 } })
    expect((await ui.find({ key: 'prompt' }))?.props?.flexDirection).toBe(direction)
    expect(await ui.find({ key: 'copy' })).toBeDefined()
    await ui.unmount()
  }
})

test('a short prompt and the expanded transcript do not fold', async ($, on) => {
  mock.store(on, { view: 'chat' })
  engine(on)
  const long = 'line\n'.repeat(30)
  for (const mount of [row('hello'), row(long, 'composer', true)]) {
    const ui = await $.ui.mount({ ...mount, surface: 'terminal' })
    expect(await ui.find({ key: 'fold' })).toBeUndefined()
    await ui.unmount()
  }
})

test('a long code block folds to its first lines and copies whole', async ($, on) => {
  mock.clock(on)
  mock.store(on, { view: 'chat' })
  engine(on)
  const { copied } = clipboard(on)
  const source = Array.from({ length: 60 }, (_, i) => `x = ${i + 1}`).join('\n')
  const ui = await $.ui.mount(code(source))
  expect((await ui.find({ type: 'Text', text: /python/ }))?.text).toBe('python')
  expect((await ui.find({ key: 'fold' }))?.text).toBe('Show more (60 lines)')
  await ui.press({ key: 'copy' })
  await ui.press({ key: 'fold' })
  expect((await ui.find({ key: 'fold' }))?.text).toBe('Show less')
  expect(copied).toEqual([source])
  await ui.unmount()
})

const FOOTER = {
  plugin: 'chat-view',
  component: 'SessionMode',
  requestId: 'footer',
  props: { modes: [] },
  surface: 'terminal',
} as never

test('tui by default: every row keeps the engine\'s drawing', async ($, on) => {
  mock.store(on, {})
  engine(on)
  for (const mount of [{ ...row('hello'), surface: 'terminal' } as const, reply('hi'), code('x = 1')]) {
    const ui = await $.ui.mount(mount)
    expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
    expect(await ui.find({ type: 'Button' })).toBeUndefined()
    await ui.unmount()
  }
})

test('the footer label switches the view, and the transcript follows', async ($, on) => {
  mock.store(on, {})
  engine(on)
  const footer = await $.ui.mount(FOOTER)
  const prompt = await $.ui.mount({ ...row('hello'), surface: 'terminal' })
  expect((await footer.find({ key: 'chat-view' }))?.text).toBe('tui')

  await footer.press({ key: 'chat-view' })
  expect((await footer.find({ key: 'chat-view' }))?.text).toBe('chat')
  expect(await prompt.find({ key: 'copy' })).toBeDefined()

  await footer.press({ key: 'chat-view' })
  expect((await footer.find({ key: 'chat-view' }))?.text).toBe('tui')
  expect(await prompt.find({ key: 'copy' })).toBeUndefined()
  await footer.unmount()
  await prompt.unmount()
})

test('/chat-view toggles, sets and reports the view', async ($, on) => {
  mock.store(on, {})
  const run = async (args: string) => (await $.command.run({ command: 'chat-view', args } as never)).text
  expect(await run('status')).toBe('tui view')
  expect(await run('')).toBe('chat view')
  expect(await run('chat')).toBe('chat view')
  expect(await run('status')).toBe('chat view')
  expect(await run('tui')).toBe('tui view')
  expect(await run('fancy')).toBe('use /chat-view [chat|tui|status]')
})

const closing = (durationMs: number, more: { isExpanded?: boolean } = {}) =>
  ({
    plugin: 'chat-view',
    component: 'TurnDuration',
    requestId: 'line-1',
    props: { word: 'Baked', durationMs, ...more },
    surface: 'terminal',
  }) as const

test('a reply shows when its turn ended and how long it took, and the closing line goes', async ($, on) => {
  mock.store(on, { view: 'chat' })
  mock.clock(on, { now: new Date(2026, 0, 2, 8, 5).getTime() })
  // Beneath the mod: the engine's own line, with a row another plugin drew under it.
  on('ui.render', { component: 'TurnDuration' }, ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {{ type: 'engine', ref: 0 }}
        <Text>facts</Text>
      </Box>
    )
  })
  engine(on)
  on('session.messages', () => ({
    value: [{ role: 'assistant', text: 'hi', toolUses: [], uuid: '33b3962a-230f-4416-845f-bb8cd6325107' }],
  }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  await $.turn.complete({ answer: 'hi', durationMs: 64_200, isAborted: false, turnId: 'turn-1', reason: 'answer' })

  // Claude Code draws the message under its uuid, or with the last group replaced.
  for (const requestId of ['33b3962a-230f-4416-845f-bb8cd6325107', '33b3962a-230f-4416-845f-000000000000']) {
    const shown = await $.ui.mount({ ...reply('hi'), requestId })
    expect((await shown.find({ type: 'Text', text: /·/ }))?.text).toBe('1m 4s · 8:05')
    await shown.unmount()
  }
  const other = await $.ui.mount({ ...reply('hi'), requestId: 'message-1' })
  expect(await other.find({ type: 'Text', text: /·/ })).toBeUndefined()
  await other.unmount()

  // The turn no reply shows, and the ctrl+o transcript, keep the line. Another
  // plugin's row under it always stays.
  for (const [mount, hasLine] of [
    [closing(64_200), false],
    [closing(64_200, { isExpanded: true }), true],
    [closing(3_000), true],
  ] as const) {
    const ui = await $.ui.mount(mount)
    expect((await ui.find({ type: 'Text' }))?.text).toBe('facts')
    expect((await ui.find({ type: 'engine' })) !== undefined).toBe(hasLine)
    await ui.unmount()
  }
})
