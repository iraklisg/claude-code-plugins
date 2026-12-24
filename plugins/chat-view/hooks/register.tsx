import { atom, memberOf, read, update } from 'claude-code'
import type { CoreEngineInterface, Elements, EngineInterface, Register, RenderNode } from 'claude-code'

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

// When a row was last copied, 0 once its tick has gone.
const copiedAt = atom({ plugin: 'chat-view', key: 'copiedAt' } as const, 0)
const TICK_MS = 2000

// The turn a reply closed, by the reply's message id, and which durations a reply
// shows. The closing line knows its turn by the duration alone.
const ending = atom({ plugin: 'chat-view', key: 'ending' } as const, null)
const isShown = atom({ plugin: 'chat-view', key: 'isShown' } as const, false)

// The transcript may draw a message under an id of its own, with the last group of its
// uuid replaced (`…-000000000000`). The groups before it are the same in both.
const messageOf = (id: string) => ({ requestId: id.split('-').slice(0, 4).join('-') })

const durationOf = (ms: number) => {
  const seconds = Math.max(1, Math.floor(ms / 1000))
  const minutes = Math.floor(seconds / 60)
  if (minutes === 0) return `${seconds}s`
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`

  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}
const timeOf = (at: number) => {
  const date = new Date(at)

  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`
}

// Takes the engine's own line out and keeps what other plugins drew around it (zen's facts).
const withoutEngine = (node: RenderNode): RenderNode | null => {
  if (typeof node !== 'object' || !('type' in node)) return node
  if (node.type === 'engine') return null
  if (!('children' in node) || node.children === undefined) return node
  const children = node.children.map(withoutEngine).filter(child => child !== null)

  return { ...node, children } as RenderNode
}

// The spaces are part of the button and take its fill. The last one is also room for
// the icon, wider than its cell in many fonts.
const COPY = ' \uf0c5 '
const COPIED = ' \uf00c '

// Drawing a huge paste in full slows the transcript. ctrl+o still shows all of
// it, and the copy always takes the whole prompt.
const MAX_DRAWN = 10_000

// Claude Code wraps a pasted block in tags for the model; the person never typed them.
const PASTED = /<pasted_content id="([^"]+)">\n?([\s\S]*?)\n?<\/pasted_content id="\1">/g
const OUTER_BLANK_LINES = /^(?:[ \t]*\n)+|\s+$/g

// A terminal cannot round a filled box. Its edge rows are half filled, and its
// corners a quarter, which cuts a small step out of each. Most terminals draw these
// characters themselves, to the pixel; the diagonal ones of "Symbols for Legacy
// Computing" often come from a font and leave gaps.
const EDGE = { top: '▄', bottom: '▀' } as const
const LEFT = { top: '▗', bottom: '▝' } as const
const RIGHT = { top: '▖', bottom: '▘' } as const
const FILL = 'userMessageBackground'

// The lightest fill Claude Code's themes have, there in light and dark ones alike.
const CODE_FILL = 'bashMessageBackgroundColor'

// Cells around a prompt's text: a side and two spaces at each end.
const PROMPT_PADDING = 2
const CHROME = 2 * (1 + PROMPT_PADDING)

// From this many columns prompts sit on the left, over the replies, as Telegram does
// in a wide window: on the right they would be far from the text they belong to.
const WIDE_COLUMNS = 160

// Lines a reply up with the text of the tool and timer rows, past their markers.
const REPLY_INDENT = 2

// Cells around the code: the reply's indent, and a side and a space at each end.
const CODE_CHROME = 6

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

// A filled box around `body`, which takes `rows` rows. Reversed so the body is
// painted last: painting over a row after it makes a selection forget which rows are
// one wrapped line.
const filledBox = (
  elements: Terminal,
  { rows, columns, fill, isWide = false }: { rows: number; columns: number; fill: string; isWide?: boolean },
  body: ReturnType<Terminal['Box']>,
) => {
  const { Box, Text } = elements
  const flexGrow = isWide ? 1 : 0
  const side = ({ top, bottom }: { top: string; bottom: string }) => (
    <Box flexShrink={0} width={1} overflow="hidden">
      {shield(elements, { rows: rows + 2, cells: 1, columns })}
      <Box flexDirection="column" flexShrink={0} width={1}>
        <Text color={fill}>{top}</Text>
        <Box flexGrow={1} backgroundColor={fill} />
        <Text color={fill}>{bottom}</Text>
      </Box>
    </Box>
  )
  const edge = (char: string) => (
    <Box flexDirection="row-reverse" flexShrink={0} height={1} overflow="hidden">
      {shieldFromRight(elements, { rows: 1, columns, color: fill, char, isInBox: true })}
    </Box>
  )

  return (
    <Box flexDirection="row-reverse" flexGrow={flexGrow} flexShrink={1}>
      {side(RIGHT)}
      <Box flexDirection="row" flexGrow={flexGrow} flexShrink={1}>
        {side(LEFT)}
        <Box flexDirection="column" flexGrow={flexGrow} flexShrink={1}>
          {edge(EDGE.top)}
          {body}
          {edge(EDGE.bottom)}
        </Box>
      </Box>
    </Box>
  )
}

// The rows a Text takes at `cells` wide, broken between words.
const wordWrappedRows = (text: string, cells: number) =>
  text.split('\n').reduce((sum, line) => {
    let rows = 1
    let used = 0
    for (const word of line.split(' ')) {
      const length = cellsOf(word)
      const start = used === 0 ? 0 : used + 1
      if (start + length <= cells) {
        used = start + length
        continue
      }
      if (used > 0) rows += 1
      rows += Math.max(0, Math.ceil(length / cells) - 1)
      used = length % cells || cells
    }
    return sum + rows
  }, 0)

// A mouse selection paints whole rows, and nothing in the mod API opts a cell
// out. A Code's line-number gutter is left out, so one lies under each part that
// is not the text, with spaces, or `char`, painted over its numbers. Each gutter has a
// cover of its own: right after a resize the terminal lays the old drawing out at the
// new width, and one cover for the whole row, cut at the window's edge, shows numbers.
//
// Negative margins cancel their size, so they move nothing, and the parent, a row,
// has to clip them. `position: "absolute"` would not do: the terminal moves an
// absolute Box that starts above the window down to its first row, so the shield of
// a card scrolled partly out of view would lie over the rows below and take their
// pointer.
type ShieldProps = { rows: number; cells: number; columns: number; fill?: string; color?: string; char?: string }
const shield = (
  { Box, Code, Text }: Terminal,
  { rows, cells, columns, fill, color, char = ' ' }: ShieldProps,
) =>
  rows * columns <= MAX_BLANKS && (
    <Box
      flexDirection="column"
      flexShrink={0}
      width={cells}
      height={rows}
      marginRight={-cells}
      marginBottom={-rows}
    >
      <Box flexDirection="row" flexShrink={0} height={rows}>
        {Array.from({ length: Math.ceil(cells / GUTTER_CELLS) }, (_, i) => (
          <Box flexDirection="column" flexShrink={0} width={GUTTER_CELLS} height={rows}>
            <Box flexShrink={0} height={rows} marginBottom={-rows}>
              <Code source={Array.from({ length: rows }, () => ' ').join('\n')} startLine={GUTTER_LINE} />
            </Box>
            <Text backgroundColor={fill} color={color}>
              {Array.from({ length: rows }, () => char.repeat(Math.min(GUTTER_CELLS, cells - i * GUTTER_CELLS))).join('\n')}
            </Text>
          </Box>
        ))}
      </Box>
    </Box>
  )

// A shield for a row that may reach the window's right edge. A cover that crosses that
// edge is not painted, so whole gutters are laid from there inwards, at any width. It
// goes first in a `row-reverse` Box. The last cell of a gutter can still be selected,
// so a row inside a filled box, which has a side to its right, puts it under that side.
type FromRightProps = Omit<ShieldProps, 'cells'> & { isInBox?: boolean }
const shieldFromRight = (elements: Terminal, { columns, isInBox = false, ...props }: FromRightProps) => {
  const { Box } = elements
  const cells = Math.ceil(columns / GUTTER_CELLS) * GUTTER_CELLS
  const under = isInBox ? 1 : 0

  return (
    <Box flexShrink={0} width={cells} marginLeft={under - cells} marginRight={-under}>
      {shield(elements, { ...props, cells, columns })}
    </Box>
  )
}

// Hidden until the pointer is over the nearest keyed Box. It gets a light fill under
// the pointer, as Claude Code's own buttons do. A copy turns it into a tick on a dark
// fill, which stays in view for a moment wherever the pointer goes.
const copyButton = async (
  $: EngineInterface,
  { Box, Button, Text }: Terminal,
  { requestId, text, what }: { requestId: string; text: string; what: 'prompt' | 'reply' | 'code' },
) => {
  const copied = memberOf(copiedAt, { requestId })
  const isCopied = (await read($, copied)) !== 0

  // The terminal inverts a hovered button. One that holds a Box gets a bar in an
  // extra column at its left instead, and the space painted last covers that.
  return (
    <Box {...(isCopied ? {} : { display: 'none', hover: { display: 'flex' } })}>
      <Box key="copy-icon">
        <Button
          key="copy"
          plain
          onPress={async press => {
            const result = await $.ui.copy({ text, surface: press.surface })
            if (!result.isCopied) {
              $.ui.toast(`Could not copy the ${what}`)
              return
            }
            const now = await $.clock.now()
            await update($, copied, () => now)
            // A later copy of the same row keeps its own full moment.
            $.clock.after(TICK_MS, () => update($, copied, at => (at === now ? 0 : at)))
          }}
        >
          <Box>
            {isCopied ? (
              <Text color="inverseText" backgroundColor="text">
                {COPIED}
              </Text>
            ) : (
              <Text color="subtle" hover={{ color: 'text', backgroundColor: FILL }}>
                {COPY}
              </Text>
            )}
          </Box>
        </Button>
        <Box position="absolute" left={0} top={0} width={1}>
          <Text> </Text>
        </Box>
      </Box>
    </Box>
  )
}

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
    const isWide = columns >= WIDE_COLUMNS
    const width = columns - inset - CHROME - (isWide ? REPLY_INDENT : 0)

    const isLong = !isExpanded && wrappedRows(text, width) > PROMPT_FOLD.limit
    const isFolded = isLong && !(await read($, memberOf(isOpen, e)))
    const drawn = isExpanded || text.length <= MAX_DRAWN ? text : `${text.slice(0, MAX_DRAWN)}…`

    const rows = (isFolded ? PROMPT_FOLD.shown : wordWrappedRows(drawn, width)) + (isLong ? 1 : 0)
    const padding = (
      <Box flexShrink={0} width={PROMPT_PADDING} overflow="hidden">
        {shield(elements, { rows, cells: PROMPT_PADDING, columns, fill: FILL })}
      </Box>
    )

    // A cut one would show its numbers when the chat widens, until the next drawing.
    const wholeGutters = Math.floor(columns / GUTTER_CELLS) * GUTTER_CELLS
    const space = (
      <Box
        flexDirection={isWide ? 'row-reverse' : 'row'}
        flexGrow={1}
        flexShrink={0}
        minWidth={inset}
        overflow="hidden"
      >
        {isWide
          ? shieldFromRight(elements, { rows: rows + 2, columns })
          : shield(elements, { rows: rows + 2, cells: wholeGutters, columns })}
        {/* Against the bubble, whose fill it gets under the pointer, so the two join up. */}
        <Box position="absolute" top={1} {...(isWide ? { left: 0 } : { right: 0 })}>
          {await copyButton($, elements, { requestId: e.requestId, text, what: 'prompt' })}
        </Box>
      </Box>
    )
    const bubble = filledBox(
      elements,
      { rows, columns, fill: FILL },
      <Box flexDirection="row-reverse" flexShrink={1} backgroundColor={FILL}>
        {padding}
        <Box flexDirection="row" flexShrink={1}>
          {padding}
          <Box flexDirection="column" flexShrink={1}>
            <Text {...(isFolded ? { maxLines: PROMPT_FOLD.shown } : {})}>{drawn}</Text>
            {isLong && foldButton($, elements, { requestId: e.requestId, isFolded, lines: text.split('\n').length })}
          </Box>
        </Box>
      </Box>,
    )

    // The space comes first on either side, so the text is painted last (see filledBox).
    return (
      <Box key="prompt" flexDirection={isWide ? 'row-reverse' : 'row'} width="100%" marginTop={1}>
        {space}
        {isWide ? (
          <Box flexDirection="row" flexShrink={1}>
            <Box flexShrink={0} width={REPLY_INDENT} overflow="hidden">
              {shield(elements, { rows: rows + 2, cells: REPLY_INDENT, columns: REPLY_INDENT })}
            </Box>
            {bubble}
          </Box>
        ) : (
          bubble
        )}
      </Box>
    )
  })

  // Kept with the transcript, so a resumed session still has them.
  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId !== undefined || e.reason !== 'answer') return done
    const rows = await $.session.messages({ last: 1 })
    const last = 'deny' in rows ? undefined : rows[0]
    if (last?.uuid === undefined || last.role !== 'assistant' || last.text.trim() === '') return done
    const closed = { durationMs: e.durationMs, at: await $.clock.now() }
    await update($, memberOf(ending, messageOf(last.uuid)), () => closed, { lasts: 'transcript' })
    await update($, memberOf(isShown, { requestId: String(e.durationMs) }), () => true, { lasts: 'transcript' })

    return done
  }).catch(($, e, next) => next(e))

  // The reply shows it under the pointer instead. A line that waits for background
  // agents, and the ctrl+o transcript, stay as they are.
  on('ui.render', { component: 'TurnDuration' }, async ($, e, next) => {
    const line = await next(e)
    if (e.props.isExpanded || e.props.waitingFor !== undefined || (await viewOf($)) === 'tui') return line
    if (!(await read($, memberOf(isShown, { requestId: String(e.props.durationMs) })))) return line
    const { Box } = $.ui.resolve(e)
    const rest = withoutEngine(line)

    return rest === null ? <Box display="none" /> : (rest as typeof line)
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || (await viewOf($)) === 'tui') return next(e)
    // No bullet, as in a chat app. The engine drops its indent along with it.
    const reply = await next({ ...e, props: { ...e.props, isFirstOfReply: false } })
    // Another plugin may hide a reply (zen does); it then gets no button.
    const isHidden = reply.type === 'Box' && reply.props?.display === 'none'
    if (isHidden || e.props.text.trim() === '') return reply
    const elements = $.ui.resolve(e)
    const { Box, Text } = elements
    const closed = await read($, memberOf(ending, messageOf(e.requestId)))
    const columns = e.viewport?.columns ?? 80
    // More rows than Markdown should need; the indent clips the rest.
    const rows = 2 * wordWrappedRows(e.props.text, columns - REPLY_INDENT) + 2

    return (
      <Box key="reply" flexDirection="column">
        {/* The engine refuses its own drawing under a Box that sets a width or flexShrink. */}
        <Box flexDirection="row">
          <Box flexShrink={0} width={REPLY_INDENT} overflow="hidden">
            {shield(elements, { rows, cells: REPLY_INDENT, columns: REPLY_INDENT })}
          </Box>
          <Box flexDirection="column" flexGrow={1}>
            {reply}
          </Box>
        </Box>
        {!e.props.isSummary && (
          <Box flexDirection="row-reverse" width="100%" height={1} overflow="hidden">
            {shieldFromRight(elements, { rows: 1, columns })}
            <Box flexDirection="row" flexGrow={1}>
              {await copyButton($, elements, { requestId: e.requestId, text: e.props.text, what: 'reply' })}
              {closed !== null && (
                <Box display="none" hover={{ display: 'flex' }} marginLeft={1}>
                  <Text color="subtle">{`${durationOf(closed.durationMs)} · ${timeOf(closed.at)}`}</Text>
                </Box>
              )}
            </Box>
          </Box>
        )}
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
    const rows = wrappedRows(drawn, columns - CODE_CHROME) + (isLong ? 1 : 0)

    const padding = (
      <Box flexShrink={0} width={1} overflow="hidden">
        {shield(elements, { rows, cells: 1, columns, fill: CODE_FILL })}
      </Box>
    )

    return (
      <Box key="code" flexDirection="row" width="100%">
        {filledBox(
          elements,
          { rows: rows + 1, columns, fill: CODE_FILL, isWide: true },
          <Box flexDirection="column" flexShrink={1} backgroundColor={CODE_FILL}>
            <Box flexDirection="row-reverse" height={1} overflow="hidden">
              {shieldFromRight(elements, { rows: 1, columns, fill: CODE_FILL, isInBox: true })}
              <Box flexGrow={1} marginLeft={1}>
                <Text dimColor>{language}</Text>
              </Box>
              <Box position="absolute" right={0} top={0}>
                {await copyButton($, elements, { requestId: e.requestId, text: source, what: 'code' })}
              </Box>
            </Box>
            <Box flexDirection="row">
              {padding}
              <Box flexDirection="column" flexGrow={1} flexShrink={1}>
                <Code source={drawn} {...(language === '' ? {} : { language })} />
                {isLong && foldButton($, elements, { requestId: e.requestId, isFolded, lines: lines.length })}
              </Box>
              {padding}
            </Box>
          </Box>,
        )}
      </Box>
    )
  })
}
