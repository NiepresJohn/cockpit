// One animated row for the Mission Control pane: the boot bar, and the burst when every test passes.
import type { ClientModule } from 'claude-code'

type Props = { kind: 'boot' | 'burst'; width: number; ascii: boolean }
type State = { t: number }

const STEPS = 14

const Fx: ClientModule<Props, State> = (p, surface) => {
  const { Text } = surface.elements
  if (surface.state === undefined) {
    surface.setState({ t: 0 })
    let t = 0
    surface.every(150, () => {
      if (t < STEPS) surface.setState({ t: ++t })
    })
  }
  const t = surface.state?.t ?? 0
  const W = Math.max(16, Math.min(60, p.width))
  if (p.kind === 'boot') {
    if (t >= STEPS) return <Text color="#9ece6a" wrap="truncate">{'>>> MISSION CONTROL ONLINE'}</Text>
    const n = Math.round((t / STEPS) * (W - 10))
    return (
      <Text wrap="truncate">
        <Text color="#7dcfff">{`boot ${(p.ascii ? '#' : '█').repeat(n)}`}</Text>
        <Text color="#334155">{(p.ascii ? '-' : '░').repeat(W - 10 - n)}</Text>
      </Text>
    )
  }
  if (t >= STEPS) return <Text color="#9ece6a" wrap="truncate">ALL TESTS PASSED</Text>
  // Sparks fly out from the middle, thinning as they go.
  const glyphs = p.ascii ? '*+.' : '✦•·'
  const row = Array.from({ length: W }, (_, i) => {
    const d = Math.abs(i - W / 2)
    return d <= (t / STEPS) * (W / 2) + 2 && (i * 7 + t * 3) % 5 === 0 ? glyphs[Math.min(2, Math.floor(t / 5))] : ' '
  }).join('')
  return <Text color={['#9ece6a', '#7dcfff', '#bb9af7', '#e0af68'][t % 4]} wrap="truncate">{row}</Text>
}

export default Fx
