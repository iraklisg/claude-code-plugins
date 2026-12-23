import { atom, read, update } from 'claude-code'
import type { BuiltinToolResults, CoreEngineInterface, Register } from 'claude-code'

import type { Agent, Band, Todo } from '../types'

// Bumped whenever a switch flips, so what reads the switches redraws.
const switched = atom({ plugin: 'zen', key: 'switched' } as const, 0)
const IDLE: Band = { activity: 'Working', tools: 0, todo: null }
const band = atom({ plugin: 'zen', key: 'band' } as const, IDLE)
const facts = atom({ plugin: 'zen', key: 'facts' } as const, [])
const agents = atom({ plugin: 'zen', key: 'agents' } as const, [])
// Text Claude wrote before a tool call this session; the final answer and the
// context of a question never land here.
const chatter = atom({ plugin: 'zen', key: 'chatter' } as const, [])
// What Claude showed while thinking in a response that asked a question: the
// engine draws it as a summary row, and it is the question's answer.
const asked = atom({ plugin: 'zen', key: 'asked' } as const, [])

// The view switch lives in $.store, which outlives the session: a /clear starts
// a new one with fresh atoms and no session.start to fill them, so an atom
// holding the switch would fall back to its initial value.
type Settings = Pick<CoreEngineInterface, 'state' | 'store'>
const viewOn = async ($: Settings) => {
  await read($, switched)

  return (await $.store.get('isOn')) !== false
}
const flip = async ($: Settings, value: boolean) => {
  await $.store.set('isOn', value)
  await update($, switched, n => n + 1)
}

// Whether a drawing shows nothing: the engine's footer with no modes.
const isBlank = (node: unknown): boolean => {
  if (node == null || node === false || node === '') return true
  if (Array.isArray(node)) return node.every(isBlank)
  if (typeof node !== 'object' || !('type' in node) || node.type === 'Button') return false

  return isBlank((node as { children?: unknown }).children)
}

// Rows that always show; every other tool's row is hidden unless it errored.
// ExitPlanMode carries the plan to approve; AskUserQuestion shows only while waiting.
const SHOWN = new Set(['ExitPlanMode', 'EndConversation'])

// The turn stops at these to wait for the user, so no final answer follows to
// cover the text written with them: it is the question's context, not chatter.
const ASKS = new Set(['AskUserQuestion', 'ExitPlanMode'])

const VERBS: Record<string, string> = {
  Read: 'Reading',
  Grep: 'Searching',
  Glob: 'Searching',
  LS: 'Reading',
  Edit: 'Editing',
  Write: 'Editing',
  Bash: 'Running',
  WebFetch: 'Researching',
  WebSearch: 'Researching',
  Agent: 'Delegating',
}

const TEST_RUNNER =
  /\b(pytest|vitest|jest|go test|cargo test|(npm|pnpm|yarn|bun)( run)? test)\b/
// A pipe or `;` hides the runner's exit code, so its summary decides too.
const TEST_FAILED = /\b[1-9]\d* (failed|failing)\b|(^|\s)FAIL(ED)?\b|--- FAIL/m

// What the hidden rows ask of Claude: text it writes between tool calls is
// hidden, so it must not carry anything the user needs. Sent while the view is on.
const VIEW = [
  '# Condensed view (zen)',
  'The user sees a condensed transcript: tool calls and diffs are hidden; failures, your final message, and text sent with a question are shown.',
  '- No preamble and no narration of steps between tool calls.',
  '- Before AskUserQuestion, answer any question the user asked in visible text in the same response; thinking is hidden and options are not an answer.',
].join('\n')

type Turn = {
  testsPassed: boolean | null
  tasks: Map<string, { subject: string; activeForm?: string; status: string }>
}

const freshTurn = (): Turn => ({
  testsPassed: null,
  tasks: new Map(),
})

// Their errors are self-corrections (a missing file, a bad pattern) Claude recovers from.
const READ_ONLY = new Set([
  'Read',
  'Grep',
  'Glob',
  'LS',
  'WebFetch',
  'WebSearch',
  'ToolSearch',
  'ListMcpResourcesTool',
  'ReadMcpResourceTool',
  'ReadMcpResourceDirTool',
  'ListAgents',
])

const isQuiet = (tool: string, isErrored: boolean, isInterrupted: boolean, isRunning: boolean) =>
  READ_ONLY.has(tool) ||
  (!isErrored &&
    !isInterrupted &&
    !SHOWN.has(tool) &&
    !(tool === 'AskUserQuestion' && isRunning))

// `/zen status` and usage replies stay; the footer label already shows a switch.
const SWITCHES = new Set(['', 'on', 'off'])

const todoOf = (
  items: ReadonlyArray<{ status: string; activeForm?: string; subject?: string; content?: string }>,
): Todo | null => {
  const live = items.filter(item => item.status !== 'deleted')
  if (live.length === 0) return null
  const doing = live.find(item => item.status === 'in_progress')

  return {
    done: live.filter(item => item.status === 'completed').length,
    total: live.length,
    current: doing?.activeForm ?? doing?.subject ?? doing?.content ?? '',
  }
}

const squash = (text: string) => text.replace(/\s+/g, ' ').trim()

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export const factsLine = (turn: Turn) =>
  turn.testsPassed === null ? '' : `◇ tests ${turn.testsPassed ? '✓' : '✗'}`

export const agentsLine = (running: readonly Agent[]) =>
  `◇ ${plural(running.length, 'agent')} running · ${running.map(one => one.description).join(', ')}`

export const bandLine = (state: Band, running: readonly Agent[]) => {
  const agents = running.length > 0 ? ` · ${plural(running.length, 'agent')}` : ''
  if (state.todo !== null) {
    const { done, total, current } = state.todo
    const bar = '▰'.repeat(done) + '▱'.repeat(Math.max(0, total - done))

    return `${bar} ${done}/${total}${current ? ` · ${current}` : ''}${agents}`
  }

  return `◇ ${state.activity} · ${plural(state.tools, 'tool')}${agents}`
}

export const register: Register = on => {
  let turn = freshTurn()

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'zen',
      description: 'Toggle the zen view (on, off, status)',
    })

    return next(e)
  }).catch(($, e, next) => next(e))

  on('command.run', { command: 'zen' }, async ($, e) => {
    const args = e.args.trim().toLowerCase()
    const view = await viewOn($)

    if (args === 'status') return { text: `view ${view ? 'on' : 'off'}` }
    if (args !== '' && args !== 'on' && args !== 'off') return { text: 'use /zen [on|off|status]' }

    const next = args === '' ? !view : args === 'on'
    await flip($, next)

    return { text: `view ${next ? 'on' : 'off'}` }
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      turn = freshTurn()
      await update($, band, () => IDLE)
      // turn.complete drops an agent as it ends; this catches one killed instead.
      const ended = new Set(
        (await $.agent.list())
          .filter(one => ['completed', 'failed', 'killed'].includes(one.status))
          .map(one => one.id),
      )
      await update($, agents, list => list.filter(one => !ended.has(one.id)))
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  on('agent.spawn', async ($, e, next) => {
    const spawned = await next(e)
    const id = spawned.agentId
    if (id !== undefined) {
      await update($, agents, list => [...list, { id, description: e.description }])
    }

    return spawned
  }).catch(($, e, next) => next(e))

  on('tool.call', async ($, e, next) => {
    if (e.agentId !== undefined) return next(e)

    await update($, band, state => ({
      ...state,
      activity: VERBS[e.tool] ?? 'Working',
      tools: state.tools + 1,
    }))
    const ran = await next(e)
    if (ran.deny !== undefined) return ran

    if (e.tool === 'Bash' && TEST_RUNNER.test(e.command)) {
      turn.testsPassed = ran.isError !== true && !TEST_FAILED.test(ran.text ?? '')
    } else if (e.tool === 'TodoWrite') {
      const todo = todoOf(e.todos)
      await update($, band, state => ({ ...state, todo }))
    } else if (e.tool === 'TaskCreate' && ran.isError !== true) {
      const created = ran.result as BuiltinToolResults['TaskCreate']
      turn.tasks.set(created.task.id, {
        subject: e.subject,
        activeForm: e.activeForm,
        status: 'pending',
      })
      const todo = todoOf([...turn.tasks.values()])
      await update($, band, state => ({ ...state, todo }))
    } else if (e.tool === 'TaskUpdate' && ran.isError !== true) {
      const prior = turn.tasks.get(e.taskId) ?? { subject: e.subject ?? '', status: 'pending' }
      turn.tasks.set(e.taskId, {
        subject: e.subject ?? prior.subject,
        activeForm: e.activeForm ?? prior.activeForm,
        status: e.status ?? prior.status,
      })
      const todo = todoOf([...turn.tasks.values()])
      await update($, band, state => ({ ...state, todo }))
    }

    return ran
  }).catch(($, e, next) => next(e))

  on('turn.step', async function* ($, e, next) {
    const stream = next(e)
    let thought = ''
    let chunk = await stream.next()
    while (chunk.done !== true) {
      if (chunk.value.kind === 'thinking') thought += chunk.value.text
      yield chunk.value
      chunk = await stream.next()
    }
    const step = chunk.value
    const text = squash(step.answer)
    const asks = step.toolUses.some(use => ASKS.has(use.name))
    if (e.agentId === undefined && step.toolUses.length > 0 && !asks && text !== '') {
      await update($, chatter, list => [...list, text].slice(-200))
    }
    if (e.agentId === undefined && asks && squash(thought) !== '') {
      await update($, asked, list => [...list, squash(thought)].slice(-50))
    }

    return step
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    const agentId = e.agentId
    if (agentId !== undefined) {
      await update($, agents, list => list.filter(one => one.id !== agentId))

      return done
    }

    await update($, band, () => IDLE)
    const line = e.reason === 'answer' ? factsLine(turn) : ''
    if (line !== '') {
      await update($, facts, list => [...list, { durationMs: e.durationMs, line }].slice(-50))
    }

    return done
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'TurnDuration' }, async ($, e, next) => {
    const ended = await next(e)
    if (!(await viewOn($))) return ended
    const match = (await read($, facts)).find(
      one => Math.abs(one.durationMs - e.props.durationMs) < 1000,
    )
    if (match === undefined) return ended
    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="column">
        {ended}
        <Text dimColor>{match.line}</Text>
      </Box>
    )
  })

  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    if (!(await viewOn($))) return composed

    return {
      sections: [...composed.sections, { id: 'zen:view', text: VIEW, scope: 'session' }],
    }
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    if (!(await viewOn($))) return next(e)
    const text = squash(e.props.text)
    // A summary row is hidden unless it is what Claude showed with a question.
    const isAnswerToAsk = text !== '' && (await read($, asked)).some(one => one.includes(text))
    const isChatter =
      (e.props.isSummary === true && !isAnswerToAsk) ||
      (text !== '' && (await read($, chatter)).some(one => one.includes(text)))
    if (!isChatter) return next(e)
    const { Box } = $.ui.resolve(e)

    return <Box display="none" />
  })

  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const { tool, isErrored, isInterrupted, isRunning } = e.props
    if (!(await viewOn($)) || !isQuiet(tool, isErrored, isInterrupted, isRunning)) {
      return next(e)
    }
    const { Box } = $.ui.resolve(e)

    return <Box display="none" />
  })

  on('ui.render', { component: 'ToolResult' }, async ($, e, next) => {
    const { tool, isErrored } = e.props
    if (!(await viewOn($)) || !isQuiet(tool, isErrored, false, false)) return next(e)
    const { Box } = $.ui.resolve(e)

    return <Box display="none" />
  })

  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
    const hasTrouble = e.props.calls.some(
      call => !isQuiet(call.tool, call.isErrored, call.isInterrupted, call.isRunning),
    )
    if (e.props.isExpanded || hasTrouble || !(await viewOn($))) return next(e)
    const { Box } = $.ui.resolve(e)

    return <Box display="none" />
  })

  // Clicking `zen` toggles the view; it stays drawn when off (`zen off`) so a
  // click can bring it back. Drawn after what `next(e)` drew: the engine's modes
  // and other plugins' labels (ste's) share this footer.
  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    const view = await viewOn($)
    const { Box, Text, Button } = $.ui.resolve(e)
    const below = await next(e)

    return (
      <Box flexDirection="row">
        {isBlank(below) ? null : below}
        {isBlank(below) ? null : <Text dimColor> · </Text>}
        <Button key="zen" plain dimColor onPress={() => flip($, !view)}>
          {view ? 'zen' : 'zen off'}
        </Button>
      </Box>
    )
  })

  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const { origin, task, from, isExpanded } = e.props
    const isTaskDone =
      origin.kind === 'task-notification' && task?.status !== 'failed' && task?.status !== 'killed'
    const isAgentMessage = from !== undefined && origin.kind === 'unclassified'
    if (isExpanded || !(isTaskDone || isAgentMessage) || !(await viewOn($))) return next(e)
    const { Box } = $.ui.resolve(e)

    return <Box display="none" />
  })

  on('ui.render', { component: 'CommandOutput', props: { command: 'zen' } }, ($, e, next) => {
    if (e.props.isErrored || !SWITCHES.has(e.props.args.trim().toLowerCase())) return next(e)
    const { Box } = $.ui.resolve(e)

    return <Box display="none" />
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || !(await viewOn($))) return next(e)
    const running = await read($, agents)
    if (!e.props.isWorking && running.length === 0) return next(e)
    const line = e.props.isWorking ? bandLine(await read($, band), running) : agentsLine(running)
    const below = await next(e)
    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="column">
        {below}
        <Text dimColor wrap="truncate">{line}</Text>
      </Box>
    )
  })

  // Each plugin has a row of its own in the band (devtools-lens lists pages),
  // stacked in the plugins' order: put the progress line last, beside the prompt.
  on('ui.render', { component: 'AbovePromptList' }, async ($, e, next) => {
    const { rows } = e.props
    const own = rows.filter(row => row.plugin === 'zen')
    if (own.length === 0 || !(await viewOn($))) return next(e)

    return next({ ...e, props: { ...e.props, rows: [...rows.filter(row => row.plugin !== 'zen'), ...own] } })
  }).catch(($, e, next) => next(e))
}
