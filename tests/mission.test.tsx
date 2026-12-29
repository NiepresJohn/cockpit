import { expect, test } from 'claude-code/testing'

test('/cockpit mission draws every panel from demo data', async ($, on) => {
  on('command.register', () => ({ value: { command: 'cockpit' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('clock.now', () => ({ value: 10_000_000 }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'cockpit', args: 'demo' } as never)
  for (const columns of [60, 140]) {
    const ui = await $.ui.mount({ plugin: 'cockpit', component: 'Pane', requestId: 'mission-control', surface: 'terminal', props: { bodyColumns: columns, title: 'Mission Control', isFocused: false } } as never)
    for (const n of ['01', '02', '03', '04', '05', '06', '07']) expect(await ui.find({ type: 'Text', text: new RegExp(`${n} //`) })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Search\.tsx/ })).toBeDefined()
    await ui.unmount()
  }
})
