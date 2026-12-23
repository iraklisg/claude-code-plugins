import { atom, memberOf, read, update } from 'claude-code'
import type { CoreEngineInterface, Elements, EngineInterface, Register } from 'claude-code'

// The view lives in $.store, which outlives the session and /clear. Bumped on
// every change, so the transcript and the footer redraw.
const switched = atom({ plugin: 'chat-view', key: 'switched' } as const, 0)

type View = 'tui' | 'chat'
type Settings = Pick<CoreEngineInterface, 'state' | 'store'>
const viewOf = async ($: Settings): Promise<View> => {
  await read($, switched)

  return (await $.store.get('view')) === 'chat' ? 'chat' : 'tui'
}
const choose = async ($: Settings, view: View) => {
  await $.store.set('view', view)
  await update($, switched, n => n + 1)
}
const other = (view: View): View => (view === 'chat' ? 'tui' : 'chat')

// The footer label already shows a switch, so its output is hidden.
const SWITCHES = new Set(['', 'chat', 'tui'])

// Whether a drawing shows nothing: the engine's footer with no modes.
const isBlank = (node: unknown): boolean => {
  if (node == null || node === false || node === '') return true
  if (Array.isArray(node)) return node.every(isBlank)
  if (typeof node !== 'object' || !('type' in node) || node.type === 'Button') return false

  return isBlank((node as { children?: unknown }).children)
}

const isOpen = atom({ plugin: 'chat-view', key: 'isOpen' } as const, false)

// The spaces are part of the button: they make it five cells wide to click.
const COPY = '  \uf0c5  '

// Drawing a huge paste in full slows the transcript. ctrl+o still shows all of
// it, and the copy always takes the whole prompt.
const MAX_DRAWN = 10_000

// Claude Code wraps a pasted block in tags for the model; the person never typed them.
const PASTED = /<pasted_content id="([^"]+)">\n?([\s\S]*?)\n?<\/pasted_content id="\1">/g
const OUTER_BLANK_LINES = /^(?:[ \t]*\n)+|\s+$/g

// A terminal cannot round a filled box, so the bubble's outer columns are drawn
// as glyphs: half circles for one row, blocks with a cut corner for more.
const PILL = { left: ['\ue0b6'], right: ['\ue0b4'] } as const
const BLOCK = { left: ['\u{1fb42}', '\u{1fb53}'], right: ['\u{1fb4d}', '\u{1fb5e}'] } as const
const FILL = 'userMessageBackground'

// Cells around the text: a space and a cap at each side.
const CHROME = 4

// Past the limit, a prompt or a code block is folded to its first rows. The gap
// keeps a fold from hiding only a line or two.
const PROMPT_FOLD = { limit: 15, shown: 10 }
const CODE_FOLD = { limit: 40, shown: 25 }

// A nine-digit line number, the most a Code takes, and the cells that gutter takes.
const GUTTER_LINE = 100_000_000
const GUTTER_CELLS = 11

// The engine draws 100,000 characters to a row, the spaces over the gutters
// included; a prompt that needs more than this many keeps the plain selection.
const MAX_BLANKS = 40_000

// East Asian letters and emoji count as two cells.
const cellsOf = (line: string) =>
  [...line].reduce((sum, char) => sum + ((char.codePointAt(0) ?? 0) < 0x1100 ? 1 : 2), 0)

// About how many rows the text takes, wrapped at `cells`.
const wrappedRows = (text: string, cells: number) =>
  text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(cellsOf(line) / cells)), 0)

type Terminal = Elements['terminal']

// A generous count of the rows a text takes, wide letters and wrapping included.
const rowsOf = (text: string, columns: number) =>
  text.split('\n').reduce((sum, line) => sum + 1 + Math.ceil((line.length * 4) / columns), 0)

// A mouse selection paints whole rows, and nothing in the mod API opts a cell
// out. A Code's line-number gutter is left out, so one lies under each part that
// is not the text, with spaces painted over its numbers. It fills its parent Box.
const shield = (
  { Box, Code, Text }: Terminal,
  { rows, cells, columns, fill }: { rows: number; cells: number; columns: number; fill?: string },
) =>
  rows * columns <= MAX_BLANKS && (
    <Box position="absolute" left={0} right={0} top={0} bottom={0} overflow="hidden">
      <Box position="absolute" left={0} top={0} flexDirection="row">
        {Array.from({ length: Math.ceil(cells / GUTTER_CELLS) }, () => (
          <Box flexShrink={0} width={GUTTER_CELLS}>
            <Code source={'\n'.repeat(rows)} startLine={GUTTER_LINE} />
          </Box>
        ))}
      </Box>
      <Box position="absolute" left={0} top={0} width={cells}>
        <Text backgroundColor={fill}>{Array.from({ length: rows }, () => ' '.repeat(cells)).join('\n')}</Text>
      </Box>
    </Box>
  )

// Hidden until the pointer is over the nearest keyed Box.
const copyButton = ($: EngineInterface, { Box, Button }: Terminal, text: string, what: 'prompt' | 'reply' | 'code') => (
  <Box display="none" hover={{ display: 'flex' }}>
    <Button
      key="copy"
      label={COPY}
      plain
      onPress={async press => {
        const { isCopied } = await $.ui.copy({ text, surface: press.surface })
        const name = `${what[0]?.toUpperCase()}${what.slice(1)}`
        $.ui.toast(isCopied ? `${name} copied` : `Could not copy the ${what}`)
      }}
    />
  </Box>
)

const foldButton = (
  $: EngineInterface,
  { Button }: Terminal,
  { requestId, isFolded, lines }: { requestId: string; isFolded: boolean; lines: number },
) => (
  <Button
    key="fold"
    label={isFolded ? `Show more (${lines} ${lines === 1 ? 'line' : 'lines'})` : 'Show less'}
    plain
    dimColor
    hover={{ dimColor: false, underline: true }}
    onPress={() => update($, memberOf(isOpen, { requestId }), () => isFolded)}
  />
)

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'chat-view',
      description: 'Switch the transcript between the chat and TUI views (chat, tui, status)',
    })

    return next(e)
  }).catch(($, e, next) => next(e))

  on('command.run', { command: 'chat-view' }, async ($, e) => {
    const args = e.args.trim().toLowerCase()
    const view = await viewOf($)

    if (args === 'status') return { text: `${view} view` }
    if (args !== '' && args !== 'chat' && args !== 'tui') return { text: 'use /chat-view [chat|tui|status]' }

    const chosen = args === '' ? other(view) : args
    await choose($, chosen)

    return { text: `${chosen} view` }
  })

  on('ui.render', { component: 'CommandOutput', props: { command: 'chat-view' } }, ($, e, next) => {
    if (e.props.isErrored || !SWITCHES.has(e.props.args.trim().toLowerCase())) return next(e)
    const { Box } = $.ui.resolve(e)

    return <Box display="none" />
  })

  // Always drawn on the terminal, the one surface with a chat view, so a click
  // can switch it on. Goes after what `next(e)` drew: the engine's modes and
  // other plugins' labels (zen's, speak's) share this footer.
  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    if (e.surface !== 'terminal') return next(e)
    const view = await viewOf($)
    const { Box, Text, Button } = $.ui.resolve(e)
    const below = await next(e)

    return (
      <Box flexDirection="row">
        {isBlank(below) ? null : below}
        {isBlank(below) ? null : <Text dimColor> · </Text>}
        <Button key="chat-view" plain dimColor onPress={() => choose($, other(view))}>
          {view}
        </Button>
      </Box>
    )
  })

  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const { origin, isExpanded } = e.props
    const text = e.props.text.replace(PASTED, '$2').replace(OUTER_BLANK_LINES, '')
    const isPersons = origin.kind === 'composer' || origin.kind === 'bridge'
    if (e.surface !== 'terminal' || !isPersons || text === '' || (await viewOf($)) === 'tui') return next(e)
    const elements = $.ui.resolve(e)
    const { Box, Text } = elements
    // The bubble hugs its text, up to three quarters of the row.
    const columns = e.viewport?.columns ?? 80
    const inset = Math.floor(columns / 4)
    const width = columns - inset - CHROME

    const isLong = !isExpanded && wrappedRows(text, width) > PROMPT_FOLD.limit
    const isFolded = isLong && !(await read($, memberOf(isOpen, e)))
    const drawn = isExpanded || text.length <= MAX_DRAWN ? text : `${text.slice(0, MAX_DRAWN)}…`

    const caps = !drawn.includes('\n') && cellsOf(drawn) <= width ? PILL : BLOCK
    const cap = ([top, bottom]: readonly [string, string?]) => (
      <Box flexDirection="column" flexShrink={0} width={1}>
        <Text color={FILL}>{top}</Text>
        {bottom !== undefined && <Box flexGrow={1} backgroundColor={FILL} />}
        {bottom !== undefined && <Text color={FILL}>{bottom}</Text>}
      </Box>
    )

    const rows = isFolded ? PROMPT_FOLD.shown + 1 : rowsOf(drawn, columns) + 1
    const unselectable = (cells: number, fill?: string) => shield(elements, { rows, cells, columns, fill })

    return (
      <Box key="prompt" flexDirection="row" width="100%" marginTop={1}>
        <Box flexGrow={1} flexShrink={0} minWidth={inset}>
          {unselectable(columns)}
          <Box position="absolute" top={0} right={0}>
            {copyButton($, elements, text, 'prompt')}
          </Box>
        </Box>
        {/* Reversed so the text is painted last: painting over a row after it makes a
            selection forget which rows are one wrapped line. */}
        <Box flexDirection="row-reverse" flexShrink={1}>
          <Box flexDirection="row" flexShrink={0}>
            <Box width={1} backgroundColor={FILL}>
              {unselectable(1, FILL)}
            </Box>
            <Box flexShrink={0}>
              {unselectable(1)}
              {cap(caps.right)}
            </Box>
          </Box>
          <Box flexDirection="row" flexShrink={1}>
            <Box flexShrink={0}>
              {unselectable(1)}
              {cap(caps.left)}
            </Box>
            <Box flexShrink={0} width={1} backgroundColor={FILL}>
              {unselectable(1, FILL)}
            </Box>
            <Box flexDirection="column" flexShrink={1} backgroundColor={FILL}>
              <Text {...(isFolded ? { maxLines: PROMPT_FOLD.shown } : {})}>{drawn}</Text>
              {isLong && foldButton($, elements, { requestId: e.requestId, isFolded, lines: text.split('\n').length })}
            </Box>
          </Box>
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const reply = await next(e)
    if ((await viewOf($)) === 'tui') return reply
    // Another plugin may hide a reply (zen does); it then gets no button.
    const isHidden = reply.type === 'Box' && reply.props?.display === 'none'
    if (e.surface !== 'terminal' || e.props.isSummary || isHidden || e.props.text.trim() === '') return reply
    const elements = $.ui.resolve(e)
    const { Box } = elements
    const columns = e.viewport?.columns ?? 80

    return (
      <Box key="reply" flexDirection="column">
        {reply}
        <Box flexDirection="row" width="100%" height={1}>
          {shield(elements, { rows: 1, cells: columns, columns })}
          {copyButton($, elements, e.props.text, 'reply')}
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'CodeBlock' }, async ($, e, next) => {
    const { source, language, isClosed } = e.props
    if (e.surface !== 'terminal' || !isClosed || source.trim() === '' || (await viewOf($)) === 'tui') return next(e)
    const elements = $.ui.resolve(e)
    const { Box, Code, Text } = elements
    const columns = e.viewport?.columns ?? 80

    const lines = source.split('\n')
    const isLong = lines.length > CODE_FOLD.limit
    const isFolded = isLong && !(await read($, memberOf(isOpen, e)))
    const drawn = isFolded ? lines.slice(0, CODE_FOLD.shown).join('\n') : source
    const rows = rowsOf(drawn, columns) + 1

    // The shields lie under the border and the padding, the labels over the border.
    return (
      <Box key="code" width="100%">
        <Box position="absolute" left={0} right={0} top={0} height={1}>
          {shield(elements, { rows: 1, cells: columns, columns })}
        </Box>
        <Box position="absolute" left={0} right={0} bottom={0} height={1}>
          {shield(elements, { rows: 1, cells: columns, columns })}
        </Box>
        <Box position="absolute" left={0} top={0} bottom={0} width={2}>
          {shield(elements, { rows: rows + 2, cells: 2, columns })}
        </Box>
        <Box position="absolute" right={0} top={0} bottom={0} width={2}>
          {shield(elements, { rows: rows + 2, cells: 2, columns })}
        </Box>
        <Box flexDirection="column" width="100%" borderStyle="round" borderColor="subtle" paddingX={1}>
          <Code source={drawn} {...(language === '' ? {} : { language })} />
          {isLong && foldButton($, elements, { requestId: e.requestId, isFolded, lines: lines.length })}
        </Box>
        {language !== '' && (
          <Box position="absolute" left={2} top={0}>
            <Text dimColor>{` ${language} `}</Text>
          </Box>
        )}
        <Box position="absolute" right={2} top={0}>
          {copyButton($, elements, source, 'code')}
        </Box>
      </Box>
    )
  })
}
