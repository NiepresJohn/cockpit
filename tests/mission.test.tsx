import { expect, test } from 'claude-code/testing'
import { applyTask, parseTests, runout } from '../hooks/lib'
import { EMPTY } from '../hooks/lib'
import { mission } from '../hooks/mission'

test('/cockpit mission draws every panel from demo data', async ($, on) => {
  on('command.register', () => ({ value: { command: 'cockpit' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('clock.now', () => ({ value: 10_000_000 }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'cockpit', args: 'demo' } as never)
  for (const columns of [60, 140]) {
    const ui = await $.ui.mount({ plugin: 'cockpit', component: 'Pane', requestId: 'mission-control', surface: 'terminal', props: { bodyColumns: columns, title: 'Mission Control', isFocused: false } } as never)
    for (const n of ['01', '02', '03', '04', '05', '06', '07', '08', '09']) expect(await ui.find({ type: 'Text', text: new RegExp(`${n} //`) })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Search\.tsx/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /42\/43 pass/ })).toBeDefined()
    await ui.press({ key: 'sim-pass' })
    expect(await ui.find({ type: 'Text', text: /48\/48 pass/ })).toBeDefined()
    await $.command.run({ command: 'cockpit', args: 'demo' } as never)
    await ui.unmount()
  }
})

test('test output, task calls and limit samples feed the panels', async () => {
  expect(parseTests('pnpm test', ' 39 pass\n 0 fail\n')).toMatchObject({ pass: 39, fail: 0 })
  expect(parseTests('npx jest', 'Tests: 3 failed, 9 passed, 12 total')).toMatchObject({ pass: 9, fail: 3 })
  expect(parseTests('ls', '3 passed')).toBeNull()
  let tasks = applyTask([], 'TaskCreate', { subject: 'Ship it' }, '7')
  tasks = applyTask(tasks, 'TaskUpdate', { taskId: '7', status: 'completed' }, '')
  expect(tasks).toEqual([{ id: '7', title: 'Ship it', status: 'done' }])
  expect(runout([{ at: 0, five: 50, week: null }, { at: 600000, five: 60, week: null }], 'five')).toBe(40)
})

test('no panel line is wider than its panel, from a tiny pane to a huge one', async () => {
  const agent = { id: 'a', name: 'security-reviewer-long-name', tool: 'Bash', doing: 'x', status: 'running' as const, since: 0, endAt: null, steps: 99, ctx: 123456, trail: [1, 2, 3, 4, 5, 6, 7, 8] }
  const path = 'src/components/deeply/nested/Search.tsx'
  const s = {
    ...EMPTY,
    startedAt: 1,
    agents: [agent],
    log: [{ tag: 'READ', who: 'security-reviewer', msg: 'm' }],
    touches: [{ path, hits: 134 }],
    where: { ...EMPTY.where, files: [{ path, add: 1234, del: 567 }] },
    tests: { pass: 500, fail: 3, cmd: 'pnpm test' },
  }
  const text = (n: any): string => (n == null || n === false ? '' : typeof n !== 'object' ? String(n) : Array.isArray(n) ? n.map(text).join('') : text(n.children ?? n.props?.children))
  const over: string[] = []
  let panels = 0
  let checked = 0
  const walk = (n: any) => {
    if (Array.isArray(n)) return n.forEach(walk)
    if (!n || typeof n !== 'object') return
    const kids = [n.children ?? n.props?.children].flat(9)
    if (n.props?.borderStyle) {
      panels += 1
      // The stream's message and the titles are free text, cut by the terminal.
      for (const k of kids.slice(1)) {
        const line = text(k)
        if (line) checked += 1
        if (line.length > n.props.width - 4 && !/^READ|pending|no |answer/.test(line)) over.push(`${n.props.width}: ${line}`)
      }
    }
    kids.forEach(walk)
  }
  const els = { Box: 'Box', Text: 'Text', Button: 'Button', Client: 'Client' }
  for (const width of [24, 30, 40, 48, 64, 99, 100, 160, 300]) walk(mission(els, s, 600000, width, false, () => 0))
  expect(panels).toBeGreaterThan(50)
  expect(checked).toBeGreaterThan(150)
  expect(over).toEqual([])
})
