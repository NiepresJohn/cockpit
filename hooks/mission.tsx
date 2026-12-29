// The Mission Control pane: the session's telemetry as titled panels. Drawn from state alone.
import { COLORS as C, clip, clock, turnsToFull } from './lib'
import type { State } from './lib'

const WIDE = 100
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
  const panel = (title: string, rows: unknown[]) => (
    <Box flexDirection="column" width={W} borderStyle={ascii ? 'classic' : 'single'} borderColor={C.faint} paddingX={1}>
      <Text color={C.cyan} bold wrap="truncate">{title}</Text>
      {rows}
    </Box>
  )

  const full = turnsToFull(s.hist)
  const mins = s.startedAt > 0 ? (now - s.startedAt) / 60000 : 0
  const rate = s.cost !== null && mins >= 1 ? `$${(s.cost / mins).toFixed(2)}/min` : '—'
  const burn = panel('04 // forecast', [
    line(dim('ctx full   '), <Text color={C.purple}>{full === null ? '—' : `~${full} turn${full === 1 ? '' : 's'}`}</Text>),
    line(dim('burn rate  '), <Text color={C.text}>{rate}</Text>),
  ])

  const shown = [...s.agents].reverse().slice(0, 6)
  const mark = { running: C.cyan, done: C.green, failed: C.red, stopped: C.amber } as const

  const from = Math.min(now - 60000, ...shown.map(a => a.since))
  const nameW = Math.min(18, Math.floor(inner / 3))
  const track = Math.max(8, inner - nameW - 8)
  const gantt = panel(
    '01 // activity timeline',
    shown.length === 0
      ? [dim('no agents yet')]
      : shown.map(a => {
          const start = Math.min(track - 1, Math.max(0, Math.floor(((a.since - from) / (now - from)) * track)))
          const len = Math.max(1, Math.min(track - start, Math.round((((a.endAt ?? now) - a.since) / (now - from)) * track)))
          return line(dim(clip(a.name, nameW).padEnd(nameW + 1)), <Text color={C.faint}>{(ascii ? '.' : '·').repeat(start)}</Text>, <Text color={mark[a.status]}>{(ascii ? '=' : '█').repeat(len)}</Text>, <Text color={C.faint}>{(ascii ? '.' : '·').repeat(track - start - len)}</Text>, dim(` ${clock((a.endAt ?? now) - a.since)}`))
        }),
  )

  const stream = panel(
    '02 // live tool stream',
    s.log.length === 0
      ? [dim('no tool calls yet')]
      : s.log.slice(0, 10).map(l => line(<Text color={TAGS[l.tag] ?? C.green} bold>{l.tag.padEnd(6)}</Text>, dim(clip(l.who, inner < 60 ? 10 : 14).padEnd(inner < 60 ? 11 : 15)), <Text color={C.text}>{l.msg}</Text>)),
  )

  const w = s.where
  const git = panel('03 // git diff heat', [
    ...(w.files.length === 0 ? [dim('no uncommitted changes')] : []),
    ...w.files.map(f => {
      const adds = Math.round((f.add / (f.add + f.del || 1)) * 6)
      const pathW = Math.max(10, inner - 20)
      return line(dim(clip(f.path, pathW).padEnd(pathW + 1)), <Text color={C.green}>{`+${f.add} `}</Text>, <Text color={C.red}>{`-${f.del} `}</Text>, <Text color={C.green}>{on.repeat(adds)}</Text>, <Text color={C.red}>{on.repeat(f.add + f.del > 0 ? 6 - adds : 0)}</Text>)
    }),
  ])

  const top = s.touches.slice(0, 5)
  const heat = panel(
    '05 // file touch heatmap',
    top.length === 0
      ? [dim('no files touched yet')]
      : top.map((t, i) => {
          const color = [C.red, C.amber, C.purple, C.cyan, C.green][i]!
          const pathW = Math.max(10, inner - 18)
          return line(dim(clip(t.path, pathW).padEnd(pathW + 1)), ...bar((t.hits / top[0]!.hits) * 100, 12, color), <Text color={color}>{` ${t.hits}`}</Text>)
        }),
  )

  return (
    <Box flexDirection="column" overflowY="scroll">
      <Text color={C.cyan} bold wrap="truncate">{`${ascii ? '*' : '◈'} mission control`}</Text>
      {two ? (
        <Box gap={1}>
          <Box flexDirection="column">{[gantt, stream]}</Box>
          <Box flexDirection="column">{[git, burn, heat]}</Box>
        </Box>
      ) : (
        <Box flexDirection="column">{[gantt, stream, git, burn, heat]}</Box>
      )}
    </Box>
  )
}
