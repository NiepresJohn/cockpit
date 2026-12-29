import { expect, test } from 'claude-code/testing'
import { applyTask, parseTests, runout } from '../hooks/lib'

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
