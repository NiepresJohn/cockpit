import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import {
  COLORS,
  EDIT_TOOLS,
  EMPTY,
  LOG_LEN,
  touch,
  applyTask,
  parseTests,
  addAgent,
  agentCounts,
  agentStatusFor,
  aheadBehind,
  isVerb,
  VERBS,
  cardRows,
  clip,
  clock,
  compact,
  countdown,
  crossed,
  dirHint,
  doing,
  effortLevel,
  findWindow,
  modelName,
  pushHist,
  readWhere,
  restore,
  scrub,
  sweepAgents,
  usd,
  visibleAgents,
  windowLabel,
} from './lib'
import type { Agent, State } from './lib'
import { mission } from './mission'
import type { Act } from './mission'

const PANE = 'mission-control'
// A narrow dock for split terminals; a width the person drags wins. Transparent keeps the terminal's own background.
const openMission = async ($: EngineInterface) => {
  await safe(() => patch($, s => ({ fx: { kind: 'boot', n: (s.fx?.n ?? 0) + 1 } })))
  return $.ui.open({ id: PANE, title: 'Cockpit', columns: 48, backgroundColor: 'transparent' })
}

// The running main turn, for the pane's abort button.
let turnId = ''

/** The pane's buttons. The `sim-` ones inject made-up data, like `/cockpit demo`. */
async function act($: EngineInterface, a: Act) {
  const now = await $.clock.now()
  if (a === 'abort') {
    if (turnId) await $.turn.abort({ turnId }).catch(() => $.ui.toast('No running turn to abort'))
    return
  }
  await patch($, s => {
    const fx = (kind: 'boot' | 'burst') => ({ kind, n: (s.fx?.n ?? 0) + 1 })
    if (a === 'reset') return { ...EMPTY, model: s.model, where: s.where }
    if (a === 'sim-agent') return { agents: addAgent(s.agents, { id: `sim${now}`, name: `sim-agent-${s.agents.length + 1}`, tool: 'Spawn', doing: 'initializing context', status: 'running', since: now, endAt: null, steps: 0, ctx: 2400, trail: [400, 1200, 2400] }) }
    if (a === 'sim-fail') return { tests: { pass: 47, fail: 1, cmd: 'simulated test run' }, log: [{ tag: 'FAIL', who: 'sim', msg: 'assertion timeout' }, ...s.log].slice(0, LOG_LEN) }
    if (a === 'sim-limit') return { ctxPct: 94, limits: [{ kind: 'five_hour', pct: 81, resetsAt: null }, { kind: 'seven_day', pct: 96, resetsAt: null }] }
    if (a === 'sim-ask') return { asks: [{ who: 'sim', msg: '$ pnpm exec playwright test --ui' }, ...s.asks].slice(0, 5) }
    return { tests: { pass: 48, fail: 0, cmd: 'simulated test run' }, fx: fx('burst') }
  })
}

const store = atom({ plugin: 'cockpit', key: 'state' } as const, EMPTY)

/** Bookkeeping must never stop a hook from reaching `next`: swallow and carry on. */
const safe = async (f: () => unknown) => {
  try {
    await f()
  } catch {
    // shortcut: failures are dropped silently; add logging if a host exposes one
  }
}

const load = async ($: EngineInterface) => restore(await read($, store))
const patch = ($: EngineInterface, f: (s: State) => Partial<State>) =>
  update($, store, raw => {
    const s = restore(raw)
    const changes = f(s)
    // Nothing to change: hand back the same state so nothing redraws.
    return Object.keys(changes).length === 0 ? raw : { ...s, ...changes }
  })
const patchAgent = ($: EngineInterface, id: string, f: (a: Agent) => Partial<Agent>) =>
  patch($, s => ({ agents: s.agents.map(a => (a.id === id ? { ...a, ...f(a) } : a)) }))

// ---------------------------------------------------------------- pane

// Drawn as an AbovePrompt band, not a Pane: a Pane docks beside the transcript on wide terminals.
let isShown = false
// Set by `/cockpit close`: automatic showing (session and turn start) must respect it.
let closedByUser = false

// The engine unmounts a card that fails once (a stall can overrun its one-second budget) and never retries that
// key: a new key brings it back. After MAX_FAULTS the static line stays until a reload.
const MAX_FAULTS = 3
let faults = 0

const show = () => {
  isShown = true
  closedByUser = false
}

// ---------------------------------------------------------------- reads from the machine

/** Repo, branch and uncommitted diff of the folder the session is in now; outside a repo, the folder name. */
// Folder the work is really in, learned from tool calls: the session's own cwd is where it was launched.
let workDir = ''
let probing = false
let pending = false
let pendingAt: string | undefined

/** Coalesce bursts (every Bash call and edit probes): one git round at a time, one rerun for the latest ask. */
async function probeWhere($: EngineInterface, at?: string) {
  if (probing) {
    pending = true
    pendingAt = at ?? pendingAt
    return
  }
  probing = true
  try {
    await probeOnce($, at)
  } catch {
    // a failed read keeps the last known repo on the card
  } finally {
    probing = false
  }
  if (pending) {
    const next = pendingAt
    pending = false
    pendingAt = undefined
    await probeWhere($, next)
  }
}

async function probeOnce($: EngineInterface, at?: string) {
  const cwd = at ?? (workDir || (await $.session.cwd().catch(() => '')))
  const git = async (...args: string[]) => {
    const r = await $.process.run(['git', '-c', 'core.fsmonitor=false', '--no-optional-locks', ...args], { cwd: cwd || undefined, timeoutMs: 3000 }).catch(() => null)
    return r && r.exitCode === 0 ? r.stdout.trim() : ''
  }
  const where = await readWhere(git, cwd)
  const graph = (await git('log', '--graph', '--oneline', '--decorate', '-7')).split('\n').filter(Boolean).map(x => clip(x, 80))
  await patch($, s => (JSON.stringify([s.where, s.graph]) === JSON.stringify([where, graph]) ? {} : { where, graph }))
}

const sessionCost = async ($: EngineInterface) => (await $.session.usage().catch(() => null))?.cost?.usd ?? null

type Reading = {
  context: { percent?: number | null; tokens?: number | null; window: number }
  cost?: { usd?: number | null } | null
  rateLimits: { kind: string; percentUsed: number; resetsAt?: string | null }[]
}
const readingToState = (u: Reading): Partial<State> => ({
  ctxPct: u.context.percent ?? null,
  ctxTokens: u.context.tokens ?? null,
  ctxWindow: u.context.window,
  cost: u.cost?.usd ?? null,
  limits: u.rateLimits.map(r => ({ kind: r.kind, pct: r.percentUsed, resetsAt: r.resetsAt ?? null })),
})

/** Record the tokens a model step newly spent (cache reads are not new). */
async function spend($: EngineInterface, usage: unknown) {
  const u = (usage ?? {}) as Record<string, number | undefined>
  const v = (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)
  if (v <= 0) return
  const at = await $.clock.now()
  await patch($, s => ({ burn: [...s.burn, { at, v }].slice(-200) }))
}

// ---------------------------------------------------------------- hooks

export const register: Register = (on, options) => {
  const openOnStart = options.openOnStart !== false
  const ascii = options.ascii === true

  on('session.start', async ($, e, next) => {
    workDir = ''
    await safe(() => $.command.register({
      name: 'cockpit',
      description: 'Cockpit, the live session card: open, close or reset it',
      argumentHint: '[open|close|reset|demo|mission]',
    }))
    // A host without usage (headless, an SDK host, a session not yet bound) just starts without it.
    await safe(async () => {
      const u = await $.session.usage().catch(() => null)
      if (u) await patch($, () => readingToState(u))
      const started = await $.clock.now()
      // A process that died mid-turn leaves stale running state behind.
      await patch($, s => ({ running: false, activity: '', ...(s.startedAt > 0 ? {} : { startedAt: started }) }))
    })
    void probeWhere($)
    if (openOnStart) {
      show()
      // Opened unasked it waits below 110 columns (144 before the first /cockpit mission).
      void safe(() => openMission($))
    }
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    // After /clear the old gauge would lie until the next measurement.
    if (e.reason === 'clear') await safe(() => patch($, s => ({ ...EMPTY, model: s.model, where: s.where, limits: s.limits, cost: s.cost })))
    return next(e)
  })

  on('command.run', { command: 'cockpit' }, async ($, e) => {
    const verb = e.args.trim().split(/\s+/)[0] || 'open'
    if (!isVerb(verb)) return { text: `Unknown option "${verb}". Usage: /cockpit [${VERBS.join('|')}]` }
    if (verb === 'close') {
      closedByUser = true
      isShown = false
      return { text: 'Cockpit closed.' }
    }
    if (verb === 'mission') {
      await openMission($)
      return { text: 'Cockpit mission control opened.' }
    }
    if (verb === 'demo') {
      const now = await $.clock.now()
      const iso = (mins: number) => new Date(now + mins * 60000).toISOString()
      const agent = (id: string, name: string, status: Agent['status'], doing: string, ago: number): Agent => ({
        id, name, tool: 'Bash', doing, status, since: now - ago * 1000, endAt: status === 'running' ? null : now - 5000, steps: 7, ctx: 40000,
      })
      await patch($, () => ({
        model: 'claude-opus-5-5[1m]', effort: 'xhigh', running: true, turnStart: now - 95000, edits: 4,
        activity: '$ pnpm test --filter web', ctxPct: 88, ctxTokens: 880000, ctxWindow: 1000000, cost: 12.34,
        limits: [
          { kind: 'five_hour', pct: 72, resetsAt: iso(134) },
          { kind: 'seven_day', pct: 91, resetsAt: iso(3 * 1440 + 240) },
        ],
        where: { files: [{ path: 'src/components/Search.tsx', add: 58, del: 12 }, { path: 'src/hooks/useQuery.ts', add: 34, del: 8 }], repo: 'my-app', branch: 'feat/search', add: 128, del: 37, untracked: 2, ahead: 2, behind: 1 },
        agents: [
          agent('d1', 'code-reviewer', 'running', 'Read src/components/Search.tsx', 62),
          agent('d2', 'security-reviewer', 'running', '$ grep -rn userId', 41),
          agent('d3', 'tdd-guide', 'done', 'all 14 tests green', 120),
          agent('d4', 'e2e-runner', 'failed', 'timeout waiting for :5000', 90),
        ],
        tests: { pass: 42, fail: 1, cmd: 'pnpm test --filter web' },
        tasks: [{ id: '1', title: 'Add debounce to Search', status: 'queued' }, { id: '2', title: 'Review Search.tsx', status: 'running' }, { id: '3', title: 'Update API schema', status: 'done' }],
        asks: [{ who: 'security-reviewer', msg: '$ grep -rn userId src/' }],
        burn: [3, 5, 4, 8, 6, 9, 7, 11].map((v, i) => ({ at: now - (8 - i) * 60000, v: v * 400 })),
        quota: [{ at: now - 1800000, five: 60, week: 88 }, { at: now, five: 72, week: 91 }],
        graph: ['* a1b2c3d (HEAD -> feat/search) debounce query hook', '| * 9f8e7d6 (agent/security-fix) escape input', '|/', '* 5c4b3a2 add Search.tsx UI', '* 1a2b3c4 (main) base'],
        lastTurn: { ms: 83000, edits: 3 }, hist: [22, 30, 41, 38, 55, 63, 70, 74, 81, 88], tools: 142, turns: 17, startedAt: now - 4320000,
        log: [
          { tag: 'READ', who: 'code-reviewer', msg: 'Read src/components/Search.tsx' },
          { tag: 'BASH', who: 'security-reviewer', msg: '$ grep -rn userId src/' },
          { tag: 'FAIL', who: 'e2e-runner', msg: 'timeout waiting for :5000' },
        ],
        touches: [{ path: 'src/components/Search.tsx', hits: 34 }, { path: 'src/api/search.ts', hits: 22 }, { path: 'package.json', hits: 9 }],
      }))
      return { text: 'Cockpit demo loaded (fake data). /cockpit reset to clear; the next real event overwrites parts of it.' }
    }
    if (verb === 'reset') {
      await patch($, s => ({ ...EMPTY, model: s.model, where: s.where }))
      return { text: 'Cockpit reset.' }
    }
    show()
    return { text: 'Cockpit opened.' }
  })

  // A `cd` in a Bash call or a worktree switch moves the session; re-read repo, branch and diff there.
  on('classic.CwdChanged', async ($, e, next) => {
    if (typeof e.new_cwd === 'string' && e.new_cwd) workDir = e.new_cwd
    void probeWhere($, workDir || undefined)
    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) turnId = e.turnId
    void probeWhere($)
    if (openOnStart && !closedByUser) isShown = true
    await safe(async () => {
      const now = await $.clock.now()
      await patch($, s => ({ running: true, turnStart: now, edits: 0, activity: '', asks: [], agents: sweepAgents(s.agents, now) }))
    })
    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    if (!e.agentId) {
      const effort = clip(String(e.effort ?? ''), 12)
      const model = clip(String(e.model ?? ''), 64)
      await safe(() => patch($, s => (s.model === model && s.effort === effort ? {} : { model, effort })))
      const main = yield* next(e)
      await safe(() => spend($, main.usage))
      return main
    }
    const result = yield* next(e)
    await safe(() => spend($, result.usage))
    const u = result.usage ?? {}
    const ctx = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)
    const id = e.agentId
    await safe(() => patchAgent($, id, a => ({ steps: a.steps + 1, ctx: ctx > 0 ? ctx : a.ctx, ...(ctx > 0 ? { trail: [...(a.trail ?? []), ctx].slice(-12) } : {}) })))
    return result
  })

  on('session.measure', async ($, e, next) => {
    await safe(async () => {
      const before = (await load($)).limits
      const now = await $.clock.now()
      for (const r of e.rateLimits) {
        if (crossed(before.find(l => l.kind === r.kind)?.pct, r.percentUsed) === null) continue
        const reset = countdown(r.resetsAt, now)
        await safe(() => $.ui.toast(`${windowLabel(r.kind)} limit ${Math.round(r.percentUsed)}%${reset ? ` · resets in ${reset}` : ''}`))
      }
      const state = readingToState(e)
      const pct = (w: 'five' | 'seven') => findWindow(state.limits ?? [], w)?.pct ?? null
      await patch($, s => ({ ...state, quota: [...s.quota, { at: now, five: pct('five'), week: pct('seven') }].slice(-60) }))
    })
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    const tool = String(e.tool)
    const line = clip(doing(tool, e), 56)
    const dir = e.agentId ? '' : dirHint(e)
    await safe(async () => {
      if (tool === 'SubagentHandback') return
      if (e.agentId) await patchAgent($, e.agentId, () => ({ tool, doing: line }))
      else await patch($, () => ({ activity: line }))
    })
    const ran = await next(e)
    await safe(() => patch($, s => (s.asks.some(a => a.msg === line) ? { asks: s.asks.filter(a => a.msg !== line) } : {})))
    await safe(async () => {
      const done = ran as { text?: unknown; result?: unknown }
      const raw = e as unknown as { input?: unknown }
      const input = (raw.input ?? e) as Record<string, unknown>
      const created = (done.result as { task?: { id?: unknown } } | undefined)?.task?.id
      if (ran.deny === undefined && ran.isError !== true && /^(TodoWrite|TaskCreate|TaskUpdate)$/.test(tool))
        await patch($, s => ({ tasks: applyTask(s.tasks, tool, input, created === undefined ? '' : String(created)) }))
      const tests = tool === 'Bash' && typeof input.command === 'string' ? parseTests(scrub(input.command), typeof done.text === 'string' ? done.text : JSON.stringify(done.result ?? '')) : null
      if (tests)
        await patch($, s => ({ tests, ...(tests.fail === 0 && tests.pass > 0 ? { fx: { kind: 'burst' as const, n: (s.fx?.n ?? 0) + 1 } } : {}) }))
    })
    await safe(async () => {
      const didRun = ran.deny === undefined
      // The folder only moves for a call that actually ran.
      const moved = didRun && dir !== '' && dir !== workDir
      if (moved) workDir = dir
      const isEdit = didRun && ran.isError !== true && EDIT_TOOLS.has(tool)
      if (didRun && tool !== 'SubagentHandback') await patch($, s => ({ tools: s.tools + 1 }))
      if (isEdit) await patch($, s => ({ edits: s.edits + 1 }))
      if (tool === 'SubagentHandback') return
      const tag = !didRun ? 'DENY' : ran.isError === true ? 'FAIL' : isEdit ? 'EDIT' : tool.slice(0, 5).toUpperCase()
      const call = e as unknown as { file_path?: unknown; input?: { file_path?: unknown } }
      const file = call.input?.file_path ?? call.file_path
      const path = didRun && typeof file === 'string' ? clip(scrub(file.split(/[\\/]/).slice(-3).join('/')), 80) : ''
      await patch($, s => ({
        log: [{ tag, who: clip(s.agents.find(a => a.id === e.agentId)?.name || (e.agentId ? 'agent' : 'main'), 18), msg: line }, ...s.log].slice(0, LOG_LEN),
        ...(path ? { touches: touch(s.touches, path) } : {}),
      }))
      if (moved || isEdit || tool === 'Bash') void probeWhere($)
    })
    return ran
  })

  // Shown only: the permission dialog stays the one place to answer.
  on('classic.PermissionRequest', async ($, e, next) => {
    const msg = clip(doing(String(e.tool_name), { input: e.tool_input }), 56)
    const who = e.agent_id ? 'agent' : 'main'
    await safe(() => patch($, s => ({ asks: [{ who, msg }, ...s.asks].slice(0, 5) })))
    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    const started = await next(e)
    if (started.deny !== undefined || !started.agentId) return started
    const agent: Agent = {
      id: started.agentId,
      name: clip(scrub(String(e.description || e.name || e.subagentType || '')), 40),
      tool: '',
      doing: '',
      status: 'running',
      since: await $.clock.now().catch(() => Date.now()),
      endAt: null,
      steps: 0,
      ctx: 0,
    }
    await safe(() => patch($, s => ({ agents: addAgent(s.agents, agent) })))
    return started
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    await safe(async () => {
      const now = await $.clock.now()
      if (!e.agentId) {
        await patch($, s => ({ running: false, activity: '', lastTurn: { ms: e.durationMs, edits: s.edits }, turns: s.turns + 1, hist: s.ctxPct === null ? s.hist : pushHist(s.hist, s.ctxPct) }))
        const cost = await sessionCost($)
        if (cost !== null) await patch($, () => ({ cost }))
      } else {
        const id = e.agentId
        const answer = typeof e.answer === 'string' ? e.answer : ''
        await patchAgent($, id, a => (a.status === 'running' ? { status: agentStatusFor(e.reason), endAt: now, ...(answer ? { doing: clip(scrub(answer), 64) } : {}) } : {}))
      }
    })
    return done
  })

  // ---------------------------------------------------------------- drawing

  // The engine redraws the band by itself once this returns.
  on('ui.fault', ($, e, next) => {
    if (e.element === `card-${faults}`) faults += 1
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const els = $.ui.resolve(e)
    // Times move when a tool call writes state; the pane has no clock of its own.
    const [s, now] = await Promise.all([load($), $.clock.now()])
    return mission(els, s, now, e.props.bodyColumns, ascii, a => act($, a))
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (!isShown || e.props.hasSurvey) return next(e)
    const els = $.ui.resolve(e)
    const { Box, Text } = els
    const [s, now] = await Promise.all([load($), $.clock.now()]).catch(() => [null, 0] as const)
    if (!s) return next(e)
    const W = Math.max(16, e.props.bodyColumns)
    const model = modelName(s.model)
    const five = findWindow(s.limits, 'five')
    const week = findWindow(s.limits, 'seven')

    // Hosts without client modules (no animation clock) get a static one-liner, as does a card that keeps failing.
    if (!('Client' in els) || faults >= MAX_FAULTS) {
      const pct = (p?: number | null) => (p == null ? '—' : `${Math.round(p)}%`)
      return (
        <Box width={W}>
          <Text wrap="truncate">
            {`${s.running ? '◆' : '◇'} ${model}  ctx ${pct(s.ctxPct)}  5h ${pct(five?.pct)}  7d ${pct(week?.pct)}${s.cost !== null ? `  ${usd(s.cost)}` : ''}${s.where.repo ? `  ⌂ ${clip(s.where.repo, 20)}` : ''}${s.where.branch ? `  ⎇ ${clip(s.where.branch, 24)}` : ''}${s.where.add || s.where.del ? `  +${s.where.add} −${s.where.del}` : ''}`}
          </Text>
        </Box>
      )
    }

    const left = s.ctxTokens !== null && s.ctxWindow > 0 ? `${compact(Math.max(0, s.ctxWindow - s.ctxTokens))} left` : ''
    const counts = agentCounts(s.agents)
    const last = s.lastTurn && !s.running ? `✓ ${clock(s.lastTurn.ms)} · ${s.lastTurn.edits} edit${s.lastTurn.edits === 1 ? '' : 's'}` : ''
    // A short terminal keeps the transcript: fewer agent rows.
    const rows = e.viewport?.rows ?? 50
    const agents = visibleAgents(s.agents).slice(0, rows < 30 ? 2 : rows < 40 ? 4 : 6)
    return (
      <els.Client
        key={`card-${faults}`}
        module="./card.tsx"
        width={W}
        height={cardRows(W, agents)}
        props={{
          width: W,
          now,
          colors: COLORS,
          running: s.running,
          model,
          effort: s.effort,
          effortN: effortLevel(s.effort),
          repo: s.where.repo,
          branch: clip(s.where.branch, 24),
          add: s.where.add,
          del: s.where.del,
          untracked: s.where.untracked,
          five: { pct: five?.pct ?? null, tail: '', resetsAt: five?.resetsAt ?? null },
          week: { pct: week?.pct ?? null, tail: '', resetsAt: week?.resetsAt ?? null },
          ctx: { pct: s.ctxPct, tail: left },
          hist: s.hist,
          ascii,
          tools: s.tools,
          turns: s.turns,
          startedAt: s.startedAt,
          ahead: s.where.ahead,
          behind: s.where.behind,
          cost: s.cost !== null ? usd(s.cost) : '—',
          turnStart: s.turnStart,
          edits: s.edits,
          activity: s.running ? s.activity : '',
          last,
          agents,
          agentsRunning: counts.running,
          agentsTotal: counts.total,
        }}
      />
    )
  })
}
