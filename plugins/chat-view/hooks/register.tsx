import type { Elements, EngineInterface, Register } from 'claude-code'

// The spaces are part of the button: they make it five cells wide to click, and
// stand in for the bubble's own gap and padding.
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

// Cells around the text: a cap and a space at its left, the button and a cap at its right.
const CHROME = 2 + COPY.length + 1

// A nine-digit line number, the most a Code takes, and the cells that gutter takes.
const GUTTER_LINE = 100_000_000
const GUTTER_CELLS = 11

// The engine draws 100,000 characters to a row, the spaces over the gutters
// included; a prompt that needs more than this many keeps the plain selection.
const MAX_BLANKS = 40_000

// Whether the text surely fits one row: East Asian letters and emoji count as two cells.
const fitsRow = (text: string, cells: number) =>
  !text.includes('\n') &&
  [...text].reduce((sum, char) => sum + ((char.codePointAt(0) ?? 0) < 0x1100 ? 1 : 2), 0) <= cells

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

// Sits in a keyed Box, whose hover brightens it.
const copyButton = ($: EngineInterface, { Button }: Terminal, text: string, what: 'prompt' | 'reply' | 'code') => (
  <Button
    key="copy"
    label={COPY}
    plain
    dimColor
    hover={{ dimColor: false }}
    onPress={async press => {
      const { isCopied } = await $.ui.copy({ text, surface: press.surface })
      const name = `${what[0]?.toUpperCase()}${what.slice(1)}`
      $.ui.toast(isCopied ? `${name} copied` : `Could not copy the ${what}`)
    }}
  />
)

export const register: Register = on => {
  on('ui.render', { component: 'UserMessage' }, ($, e, next) => {
    const { origin, isExpanded } = e.props
    const text = e.props.text.replace(PASTED, '$2').replace(OUTER_BLANK_LINES, '')
    const isPersons = origin.kind === 'composer' || origin.kind === 'bridge'
    if (e.surface !== 'terminal' || !isPersons || text === '') return next(e)
    const elements = $.ui.resolve(e)
    const { Box, Text } = elements
    const drawn = isExpanded || text.length <= MAX_DRAWN ? text : `${text.slice(0, MAX_DRAWN)}…`

    // The bubble hugs its text, up to three quarters of the row.
    const columns = e.viewport?.columns ?? 80
    const inset = Math.floor(columns / 4)

    const caps = fitsRow(drawn, columns - inset - CHROME) ? PILL : BLOCK
    const cap = ([top, bottom]: readonly [string, string?]) => (
      <Box flexDirection="column" flexShrink={0} width={1}>
        <Text color={FILL}>{top}</Text>
        {bottom !== undefined && <Box flexGrow={1} backgroundColor={FILL} />}
        {bottom !== undefined && <Text color={FILL}>{bottom}</Text>}
      </Box>
    )

    const rows = rowsOf(drawn, columns)
    const unselectable = (cells: number, fill?: string) => shield(elements, { rows, cells, columns, fill })

    return (
      <Box flexDirection="row" width="100%" marginTop={1}>
        <Box flexGrow={1} flexShrink={0} minWidth={inset}>
          {unselectable(columns)}
        </Box>
        {/* Reversed so the text is painted last: painting over a row after it makes a
            selection forget which rows are one wrapped line. */}
        <Box key="bubble" flexDirection="row-reverse" flexShrink={1}>
          <Box flexDirection="row" flexShrink={0}>
            <Box flexShrink={0} backgroundColor={FILL}>
              {unselectable(COPY.length, FILL)}
              {copyButton($, elements, text, 'prompt')}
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
            <Box flexShrink={1} backgroundColor={FILL}>
              <Text>{drawn}</Text>
            </Box>
          </Box>
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const reply = await next(e)
    // Another plugin may hide a reply (zen does); it then gets no button.
    const isHidden = reply.type === 'Box' && reply.props?.display === 'none'
    if (e.surface !== 'terminal' || e.props.isSummary || isHidden || e.props.text.trim() === '') return reply
    const elements = $.ui.resolve(e)
    const { Box } = elements
    const columns = e.viewport?.columns ?? 80

    return (
      <Box flexDirection="column">
        {reply}
        <Box key="footer" flexDirection="row" width="100%">
          {shield(elements, { rows: 1, cells: columns, columns })}
          {copyButton($, elements, e.props.text, 'reply')}
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'CodeBlock' }, ($, e, next) => {
    const { source, language, isClosed } = e.props
    if (e.surface !== 'terminal' || !isClosed || source.trim() === '') return next(e)
    const elements = $.ui.resolve(e)
    const { Box, Code } = elements
    const columns = e.viewport?.columns ?? 80
    const rows = rowsOf(source, columns)

    // The shields lie under the border, the padding and the button.
    return (
      <Box width="100%">
        <Box position="absolute" left={0} right={0} top={0} height={1}>
          {shield(elements, { rows: 1, cells: columns, columns })}
        </Box>
        <Box position="absolute" left={0} right={0} bottom={0} height={1}>
          {shield(elements, { rows: 1, cells: columns, columns })}
        </Box>
        <Box position="absolute" left={0} top={0} bottom={0} width={2}>
          {shield(elements, { rows: rows + 2, cells: 2, columns })}
        </Box>
        <Box position="absolute" right={0} top={0} bottom={0} width={COPY.length + 1}>
          {shield(elements, { rows: rows + 2, cells: COPY.length + 1, columns })}
        </Box>
        <Box
          key="code"
          flexDirection="row-reverse"
          width="100%"
          borderStyle="round"
          borderColor="subtle"
          paddingLeft={1}
        >
          <Box flexShrink={0}>{copyButton($, elements, source, 'code')}</Box>
          <Box flexGrow={1} flexShrink={1}>
            <Code source={source} {...(language === '' ? {} : { language })} />
          </Box>
        </Box>
      </Box>
    )
  })
}
