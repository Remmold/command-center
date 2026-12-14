import { join, resolve } from 'node:path'
import { chatPane, expect, prompt, send, test } from './harness'

const AGY_APPROVAL_SCRIPT = join(resolve(__dirname, '..'), 'tools', 'fake-agy', 'scripts', 'approval.json')

test.use({
  env: {
    FAKE_AGY_SIGNED_OUT: '0',
    FAKE_AGY_SCRIPT: AGY_APPROVAL_SCRIPT
  }
})

test('set a workspace to Google, start a session, allow a command, and see the reply', async ({ launched }) => {
  const { page } = launched

  // Open Settings → Workspaces and switch e2e-workspace to Google.
  await page.keyboard.press('Control+,')
  const providerTabs = page.getByRole('tablist', { name: 'Default provider for e2e-workspace' })
  await expect(providerTabs).toBeVisible()
  await providerTabs.getByRole('tab', { name: 'Google' }).click()
  await expect(providerTabs.getByRole('tab', { name: 'Google' })).toHaveAttribute('aria-selected', 'true')

  // Open Work and start a new session in e2e-workspace (uses its Google default).
  await page.keyboard.press('Control+2')
  await page.keyboard.press('Control+t')
  await page.getByRole('option', { name: /e2e-workspace/ }).first().click()
  await page.getByRole('option', { name: /^New chat Google/ }).click()

  const pane = chatPane(page)
  await expect(prompt(page)).toBeVisible()
  await expect(page.getByText('Google', { exact: true }).first()).toBeVisible()

  // Send a prompt that runs `echo hi`, allow it from the chat approval prompt, and see output + reply.
  await send(page, 'run echo hi')
  const approval = pane.locator('[data-choice-prompt]')
  await expect(approval).toBeVisible()
  await expect(approval).toContainText('echo hi')
  await approval.getByRole('button', { name: /^1\s+Yes/i }).click()

  await expect(approval).toBeHidden()
  await expect(pane.getByText('Ran echo hi.')).toBeVisible()
})
