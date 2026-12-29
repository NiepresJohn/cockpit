// The Mission Control pane: the session's telemetry as titled panels. Drawn from state alone.
import { COLORS as C, clip, clock, compact, countdown, findWindow, modelName, turnsToFull, usd } from './lib'
import type { State } from './lib'

const WIDE = 100
const SPARK = '▁▂▃▄▅▆▇█'
const TAGS: Record<string, string> = { READ: C.cyan, BASH: C.purple, EDIT: C.amber, FAIL: C.red, DENY: C.red }

export const mission = (els: any, s: State, now: number, width: number, ascii: boolean) => {
  const { Box, Text } = els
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
  const panel = (title: string, rows: unknown[], alert = false) => (
    <Box flexDirection="column" width={W} borderStyle={ascii ? 'classic' : 'single'} borderColor={alert ? C.red : C.faint} paddingX={1}>
      <Text color={C.cyan} bold wrap="truncate">{title}</Text>
      {rows}
    </Box>
  )

  const five = findWindow(s.limits, 'five')
  const week = findWindow(s.limits, 'seven')
  const gauges = [
    { label: '5H ', pct: five?.pct, tail: countdown(five?.resetsAt, now), color: '' },
    { label: '7D ', pct: week?.pct, tail: countdown(week?.resetsAt, now), color: '' },
    { label: 'CTX', pct: s.ctxPct, tail: s.ctxTokens !== null && s.ctxWindow > 0 ? `${compact(Math.max(0, s.ctxWindow - s.ctxTokens))} left` : '', color: C.purple },
  ]
  const hot = gauges.some(g => (g.pct ?? 0) >= 90)
  const barN = Math.max(8, Math.min(24, inner - 20))
  const reactor = panel(
    `01 // reactor core  ${hot ? 'ALERT >90%' : 'nominal'}`,
    gauges.map(g => {
      const pct = g.pct ?? 0
      const color = pct >= 90 ? C.red : g.color || (pct >= 70 ? C.amber : C.green)
      return line(dim(`${g.label} `), ...bar(pct, barN, color), <Text color={color} bold>{g.pct == null ? ' —' : ` ${Math.round(pct)}%`}</Text>, dim(g.tail ? `  ${g.tail}` : ''))
    }),
    hot,
  )

  const full = turnsToFull(s.hist)
  const mins = s.startedAt > 0 ? (now - s.startedAt) / 60000 : 0
  const burn = panel('02 // burn rate & forecast', [
    line(dim('ctx per turn  '), <Text color={C.purple}>{s.hist.map(v => (ascii ? '_.-:=+*#' : SPARK)[Math.min(7, Math.max(0, Math.round((v / 100) * 7)))]).join('') || '—'}</Text>),
    line(dim('ctx full      '), <Text color={C.purple}>{full === null ? '—' : `~${full} turn${full === 1 ? '' : 's'}`}</Text>),
    line(dim('cost          '), <Text color={C.text} bold>{s.cost === null ? '—' : usd(s.cost)}</Text>, dim(s.cost !== null && mins >= 1 ? `  $${(s.cost / mins).toFixed(2)}/min` : '')),
  ])

  const running = s.agents.filter(a => a.status === 'running').length
  const shown = [...s.agents].reverse().slice(0, 6)
  const mark = { running: [ascii ? '*' : '●', C.cyan], done: [ascii ? '+' : '✓', C.green], failed: [ascii ? 'x' : '✕', C.red], stopped: [ascii ? '#' : '■', C.amber] } as const
  const agents = panel(
    `03 // agents  ${running} running ${ascii ? '-' : '·'} ${s.agents.length - running} finished`,
    shown.length === 0
      ? [dim('no agents yet')]
      : shown.flatMap(a => [
          line(<Text color={mark[a.status][1]}>{`${mark[a.status][0]} `}</Text>, <Text color={C.text} bold>{clip(a.name, Math.max(8, inner - 26))}</Text>, dim(`  ${clock((a.endAt ?? now) - a.since)}  ${a.steps} steps  ${compact(a.ctx)} ctx`)),
          line(<Text color={a.status === 'failed' ? C.red : C.dim}>{`  ${a.doing || '—'}`}</Text>),
        ]),
  )

  const from = Math.min(now - 60000, ...shown.map(a => a.since))
  const nameW = Math.min(18, Math.floor(inner / 3))
  const track = Math.max(8, inner - nameW - 8)
  const gantt = panel(
    '04 // activity timeline',
    shown.length === 0
      ? [dim('no agents yet')]
      : shown.map(a => {
          const start = Math.min(track - 1, Math.max(0, Math.floor(((a.since - from) / (now - from)) * track)))
          const len = Math.max(1, Math.min(track - start, Math.round((((a.endAt ?? now) - a.since) / (now - from)) * track)))
          return line(dim(clip(a.name, nameW).padEnd(nameW + 1)), <Text color={C.faint}>{(ascii ? '.' : '·').repeat(start)}</Text>, <Text color={mark[a.status][1]}>{(ascii ? '=' : '█').repeat(len)}</Text>, <Text color={C.faint}>{(ascii ? '.' : '·').repeat(track - start - len)}</Text>, dim(` ${clock((a.endAt ?? now) - a.since)}`))
        }),
  )

  const stream = panel(
    '05 // live tool stream',
    s.log.length === 0
      ? [dim('no tool calls yet')]
      : s.log.slice(0, 10).map(l => line(<Text color={TAGS[l.tag] ?? C.green} bold>{l.tag.padEnd(6)}</Text>, dim(clip(l.who, inner < 60 ? 10 : 14).padEnd(inner < 60 ? 11 : 15)), <Text color={C.text}>{l.msg}</Text>)),
  )

  const w = s.where
  const git = panel('06 // git diff heat', [
    line(<Text color={C.text}>{w.branch || w.repo || '—'}</Text>, dim(`  ${ascii ? '^' : '↑'}${w.ahead} ${ascii ? 'v' : '↓'}${w.behind}`), <Text color={C.green}>{`  +${w.add}`}</Text>, <Text color={C.red}>{` -${w.del}`}</Text>, <Text color={C.amber}>{`  ?${w.untracked}`}</Text>),
    ...w.files.map(f => {
      const adds = Math.round((f.add / (f.add + f.del || 1)) * 6)
      const pathW = Math.max(10, inner - 20)
      return line(dim(clip(f.path, pathW).padEnd(pathW + 1)), <Text color={C.green}>{`+${f.add} `}</Text>, <Text color={C.red}>{`-${f.del} `}</Text>, <Text color={C.green}>{on.repeat(adds)}</Text>, <Text color={C.red}>{on.repeat(f.add + f.del > 0 ? 6 - adds : 0)}</Text>)
    }),
  ])

  const top = s.touches.slice(0, 5)
  const heat = panel(
    '07 // file touch heatmap',
    top.length === 0
      ? [dim('no files touched yet')]
      : top.map((t, i) => {
          const color = [C.red, C.amber, C.purple, C.cyan, C.green][i]!
          const pathW = Math.max(10, inner - 18)
          return line(dim(clip(t.path, pathW).padEnd(pathW + 1)), ...bar((t.hits / top[0]!.hits) * 100, 12, color), <Text color={color}>{` ${t.hits}`}</Text>)
        }),
  )

  const left = [reactor, agents, stream, heat]
  const right = [burn, gantt, git]
  return (
    <Box flexDirection="column" overflowY="scroll">
      <Text wrap="truncate">
        <Text color={C.cyan} bold>{`${ascii ? '*' : '◈'} mission control  `}</Text>
        <Text color={C.text} bold>{modelName(s.model)}</Text>
        <Text color={C.purple}>{s.effort ? `  ${s.effort}` : ''}</Text>
      </Text>
      <Text color={C.dim} wrap="truncate">{`tools ${s.tools}  turns ${s.turns}  edits ${s.edits}${mins >= 1 ? `  up ${clock(mins * 60000)}` : ''}`}</Text>
      {two ? (
        <Box gap={1}>
          <Box flexDirection="column">{left}</Box>
          <Box flexDirection="column">{right}</Box>
        </Box>
      ) : (
        <Box flexDirection="column">{[reactor, agents, gantt, stream, burn, git, heat]}</Box>
      )}
    </Box>
  )
}
