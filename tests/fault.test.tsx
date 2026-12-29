import { expect, test } from 'claude-code/testing'

test('a region reported absurdly wide does not run the card past its time budget', async ($, on) => {
  on('command.register', () => ({ value: { command: 'cockpit' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('clock.now', () => ({ value: 1000 }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ plugin: 'cockpit', component: 'AbovePrompt', surface: 'terminal', props: { hasSurvey: false, bodyColumns: 100 } } as never)
  await ui.resize({ columns: 1e9, rows: 9 })
  expect((await ui.find({ type: 'Text', in: 'card-0', text: /^└/ }))?.text.length).toBe(100)
  expect((await ui.find({ type: 'Text', in: 'card-0', text: /cockpit/ }))?.text.length).toBe(100)
})
