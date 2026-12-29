// The Mission Control pane: the session's telemetry as titled panels. Drawn from state alone.
import { COLORS as C, clip, clock, compact, perMinute, runout, turnsToFull } from './lib'
import type { State } from './lib'

const WIDE = 100
const TAGS: Record<string, string> = { READ: C.cyan, BASH: C.purple, EDIT: C.amber, FAIL: C.red, DENY: C.red }

export type Act = 'abort' | 'reset' | 'sim-agent' | 'sim-fail' | 'sim-limit' | 'sim-ask' | 'sim-pass'

const SPARK = '▁▂▃▄▅▆▇█'

export const mission = (els: any, s: State, now: number, width: number, ascii: boolean, act: (a: Act) => unknown) => {
  const { Box, Text, Button, Client } = els
  const spark = (v: number[]) => {
    const max = Math.max(1, ...v)
    return v.map(n => (ascii ? '_.-:=+*#' : SPARK)[Math.round((n / max) * 7)]).join('')
  }
  const two = width >= WIDE
  const W = Math.max(20, two ? Math.floor((width - 1) / 2) : width)
  const inner = W - 4
  const on = ascii ? '#' : '▮'
  const off = ascii ? '-' : '▮'

  const bar = (pct: number, n: number, color: string) => {
    const full = Math.round((Math.min(100, Math.max(0, pct)) / 100) * n)
    return [
      <Text color={color}>{on.repeat(full)}</Text>,
      <Text color={C.faint}>{off.repeat(n - full)}</Text>,
    ]
  }
  const line = (...kids: unknown[]) => <Text wrap="truncate">{kids}</Text>
  const dim = (t: string) => <Text color={C.dim}>{t}</Text>
  const panel = (title: string, rows: unknown[]) => (
    <Box flexDirection="column" width={W} borderStyle={ascii ? 'classic' : 'single'} borderColor={C.faint} paddingX={1}>
      <Text color={C.cyan} bold wrap="truncate">{title}</Text>
      {rows}
    </Box>
  )

  const full = turnsToFull(s.hist)
  const mins = s.startedAt > 0 ? (now - s.startedAt) / 60000 : 0
  const rate = s.cost !== null && mins >= 1 ? `$${(s.cost / mins).toFixed(2)}/min` : '—'
  const tok = perMinute(s.burn, now, Math.min(36, inner - 14))
  const eta = (m: number | null) => (m === null ? '—' : `~${m >= 1440 ? `${Math.floor(m / 1440)}d${Math.floor((m % 1440) / 60)}h` : m >= 60 ? `${Math.floor(m / 60)}h${m % 60}m` : `${m}m`}`)
  const burn = panel('06 // burn rate & forecast', [
    line(dim('tok/min    '), <Text color={C.cyan}>{spark(tok)}</Text>),
    line(dim('last min   '), <Text color={C.text}>{compact(tok[tok.length - 1] ?? 0)}</Text>, dim(`   ${rate}`)),
    line(dim('5h runout  '), <Text color={C.amber}>{eta(runout(s.quota, 'five'))}</Text>),
    line(dim('7d runout  '), <Text color={C.red}>{eta(runout(s.quota, 'week'))}</Text>),
    line(dim('ctx full   '), <Text color={C.purple}>{full === null ? '—' : `~${full} turn${full === 1 ? '' : 's'}`}</Text>),
  ])

  const shown = [...s.agents].reverse().slice(0, 6)
  const mark = { running: C.cyan, done: C.green, failed: C.red, stopped: C.amber } as const

  const running = s.agents.filter(a => a.status === 'running').length
  const glyph = { running: ascii ? '*' : '●', done: ascii ? '+' : '✓', failed: ascii ? 'x' : '✕', stopped: ascii ? '#' : '■' } as const
  // Names and clocks are on the card; here: how the agents hang off the main loop, and what each one costs.
  const wide = inner >= 50
  const mid = inner >= 36
  const nameCol = Math.max(6, inner - (wide ? 34 : mid ? 18 : 10))
  const swarm = panel(`01 // agent swarm  ${running} running`, [
    line(<Text color={C.cyan} bold>{`${ascii ? '@' : '◉'} main`}</Text>),
    ...shown.map((a, i) =>
      line(<Text color={a.status === 'running' ? mark[a.status] : C.faint}>{i === shown.length - 1 ? (ascii ? '`-' : '└─') : ascii ? '|-' : '├─'}</Text>, <Text color={mark[a.status]}>{`${glyph[a.status]} `}</Text>, <Text color={C.text}>{clip(a.name, nameCol).padEnd(nameCol)}</Text>, dim(`${wide ? ` ${clip(a.tool || '—', 6).padEnd(6)}` : ''}${mid ? ` ${String(a.steps).padStart(3)}st` : ''} ${compact(a.ctx).padStart(5)}`), <Text color={mark[a.status]}>{wide ? ` ${spark((a.trail ?? []).slice(-8))}` : ''}</Text>),
    ),
  ])

  const from = Math.min(now - 60000, ...shown.map(a => a.since))
  const nameW = Math.min(18, Math.floor(inner / 3))
  const track = Math.max(4, inner - nameW - 8)
  const gantt = panel(
    '02 // activity timeline',
    shown.length === 0
      ? [dim('no agents yet')]
      : shown.map(a => {
          const start = Math.min(track - 1, Math.max(0, Math.floor(((a.since - from) / (now - from)) * track)))
          const len = Math.max(1, Math.min(track - start, Math.round((((a.endAt ?? now) - a.since) / (now - from)) * track)))
          return line(dim(clip(a.name, nameW).padEnd(nameW + 1)), <Text color={C.faint}>{(ascii ? '.' : '·').repeat(start)}</Text>, <Text color={mark[a.status]}>{(ascii ? '=' : '█').repeat(len)}</Text>, <Text color={C.faint}>{(ascii ? '.' : '·').repeat(track - start - len)}</Text>, dim(` ${clock((a.endAt ?? now) - a.since)}`))
        }),
  )

  const stream = panel(
    '03 // live tool stream',
    s.log.length === 0
      ? [dim('no tool calls yet')]
      : s.log.slice(0, 10).map(l => line(<Text color={TAGS[l.tag] ?? C.green} bold>{l.tag.padEnd(6)}</Text>, dim(inner < 34 ? '' : clip(l.who, inner < 60 ? 10 : 14).padEnd(inner < 60 ? 11 : 15)), <Text color={C.text}>{l.msg}</Text>)),
  )

  const w = s.where
  const diffRows = [
    ...(w.files.length === 0 ? [dim('no uncommitted changes')] : []),
    ...w.files.map(f => {
      const counts = [`+${f.add} `, `-${f.del} `] as const
      const barW = inner >= 34 ? 6 : 0
      const adds = Math.round((f.add / (f.add + f.del || 1)) * barW)
      const pathW = Math.max(6, inner - counts[0].length - counts[1].length - barW - 1)
      return line(dim(clip(f.path, pathW).padEnd(pathW + 1)), <Text color={C.green}>{counts[0]}</Text>, <Text color={C.red}>{counts[1]}</Text>, <Text color={C.green}>{on.repeat(adds)}</Text>, <Text color={C.red}>{on.repeat(f.add + f.del > 0 ? barW - adds : 0)}</Text>)
    }),
  ]

  const top = s.touches.slice(0, 5)
  const heat = panel(
    '05 // file touch heatmap',
    top.length === 0
      ? [dim('no files touched yet')]
      : top.map((t, i) => {
          const color = [C.red, C.amber, C.purple, C.cyan, C.green][i]!
          const barW = inner >= 32 ? 12 : 4
          const pathW = Math.max(6, inner - barW - 6)
          return line(dim(clip(t.path, pathW).padEnd(pathW + 1)), ...bar((t.hits / top[0]!.hits) * 100, barW, color), <Text color={color}>{` ${t.hits}`}</Text>)
        }),
  )

  const t = s.tests
  const total = t ? t.pass + t.fail : 0
  // Up to 96 cells; a bigger run is scaled, keeping at least one red cell for any failure.
  const cells = Math.min(96, total)
  const red = t && t.fail > 0 ? Math.max(1, Math.round((t.fail / total) * cells)) : 0
  const per = Math.max(1, Math.floor(inner / 2))
  const sq = ascii ? '#' : '■'
  const tests = panel(
    t ? `07 // tests  ${t.pass}/${total} pass${t.fail ? ` ${t.fail} fail` : ''}` : '07 // test matrix',
    !t
      ? [dim('no test run seen yet')]
      : [
          dim(clip(t.cmd, inner)),
          ...Array.from({ length: Math.ceil(cells / per) }, (_, r) => {
            const n = Math.min(per, cells - r * per)
            const reds = Math.max(0, Math.min(n, r * per + n - (cells - red)))
            return line(<Text color={C.green}>{`${sq} `.repeat(n - reds)}</Text>, <Text color={C.red}>{`${sq} `.repeat(reds)}</Text>)
          }),
        ],
  )

  const board = panel(
    '08 // task board',
    s.tasks.length === 0
      ? [dim('no tasks yet')]
      : ([['queued', C.dim], ['running', C.cyan], ['done', C.green]] as const).flatMap(([status, color]) => {
          const mine = s.tasks.filter(x => x.status === status)
          return [line(<Text color={color} bold>{`${status.toUpperCase()} ${mine.length}`}</Text>), ...mine.slice(-4).map(x => line(<Text color={C.text}>{`  ${x.title}`}</Text>))]
        }),
  )

  const approvals = panel(
    `09 // approval queue  ${s.asks.length} pending`,
    s.asks.length === 0
      ? [<Text color={C.green}>no pending permission requests</Text>]
      : [...s.asks.map(a => line(<Text color={C.amber} bold>{`? ${clip(a.who, 12)} `}</Text>, <Text color={C.text}>{a.msg}</Text>)), dim('answer in the permission dialog')],
  )

  const graph = s.graph.map(g => line(<Text color={g.includes('HEAD') ? C.green : C.dim}>{g}</Text>))
  const gitAll = panel('04 // git graph & diff heat', [...graph, ...diffRows])

  const button = (key: Act, label: string, hotkey: string) => <Button key={key} label={label} hotkey={hotkey} onPress={() => act(key)} />
  const controls = (
    <Box flexDirection="column">
      <Box gap={1} flexWrap="wrap">
        {button('abort', 'abort turn', 'x')}
        {button('reset', 'reset', 'r')}
      </Box>
      <Box gap={1} flexWrap="wrap">
        {dim('simulate')}
        {button('sim-agent', '+agent', 'a')}
        {button('sim-fail', 'test fail', 'f')}
        {button('sim-limit', 'limit 96', 'l')}
        {button('sim-ask', 'permission', 'p')}
        {button('sim-pass', 'all pass', 'g')}
      </Box>
    </Box>
  )

  return (
    <Box flexDirection="column" overflowY="scroll">
      <Text color={C.cyan} bold wrap="truncate">{`${ascii ? '*' : '◈'} cockpit // mission control`}</Text>
      {s.fx && Client ? <Client key={`fx-${s.fx.n}`} module="./fx.tsx" width={width} height={1} props={{ kind: s.fx.kind, width, ascii }} /> : null}
      {controls}
      {two ? (
        <Box gap={1}>
          <Box flexDirection="column">{[swarm, gantt, stream, heat]}</Box>
          <Box flexDirection="column">{[gitAll, burn, tests, board, approvals]}</Box>
        </Box>
      ) : (
        <Box flexDirection="column">{[swarm, gantt, stream, gitAll, heat, burn, tests, board, approvals]}</Box>
      )}
    </Box>
  )
}
