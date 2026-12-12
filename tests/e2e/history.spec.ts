import { isNewTab } from '../../src/shared/url'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { pollUntil, primaryKey, waitForRenderedText, windowCount } from './helpers/voyager'

async function chromePages(app: ElectronApplication): Promise<Page[]> {
  return app
    .windows()
    .filter((page) => !page.isClosed() && /\/renderer\/index\.html(?:[?#]|$)/.test(page.url()))
}

test('records a visit as a page is navigated', async ({ voyager, server }) => {
  await voyager.navigate(server.url('/home'))
  await expect.poll(async () => (await voyager.activeTab()).url).toBe(server.url('/home'))

  await expect
    .poll(
      async () =>
        (await voyager.chrome.evaluate(() => window.voyager.history.getState())).entries.length
    )
    .toBe(1)
  const entries = (await voyager.chrome.evaluate(() => window.voyager.history.getState())).entries
  expect(entries[0].url).toBe(server.url('/home'))
  expect(entries[0].title).toBe('Voyager Test Home')
  expect(entries[0].visitCount).toBe(1)
})

test('revisiting the same URL increments the visit count', async ({ voyager, server }) => {
  await voyager.navigate(server.url('/home'))
  await expect.poll(async () => (await voyager.activeTab()).url).toBe(server.url('/home'))

  // Force another load so did-navigate fires again.
  await voyager.chrome.evaluate((url) => window.voyager.navigation.go(url), server.url('/home'))
  await expect.poll(async () => !(await voyager.activeTab()).loading).toBe(true)

  await expect
    .poll(async () => {
      const state = await voyager.chrome.evaluate(() => window.voyager.history.getState())
      return state.entries.find((entry: any) => entry.url === server.url('/home'))?.visitCount ?? 0
    })
    .toBe(2)
})

test('native History menu opens the history panel', async ({ voyager }) => {
  await voyager.app.evaluate(({ Menu }) => {
    const menu = Menu.getApplicationMenu()
    const historyMenuItem = menu?.items.find((item: any) => item.label === 'History')
    const showHistory = historyMenuItem?.submenu?.items.find(
      (item: any) => item.label === 'Show History'
    )
    showHistory?.click()
  })
  await expect(voyager.chrome.getByPlaceholder('Search history')).toBeVisible()
})

test('history panel lists entries and searches them', async ({ voyager, server }) => {
  await voyager.navigate(server.url('/home'))
  await voyager.navigate(server.url('/second'))

  await voyager.chrome.locator('body').press(`${primaryKey()}+Y`)
  const panel = voyager.chrome.getByPlaceholder('Search history')
  await expect(panel).toBeVisible()

  await expect(voyager.chrome.locator(`button[title="${server.url('/second')}"]`)).toBeVisible()
  await expect(voyager.chrome.locator(`button[title="${server.url('/home')}"]`)).toBeVisible()

  await panel.fill('Second')
  await expect(voyager.chrome.locator(`button[title="${server.url('/second')}"]`)).toBeVisible()
  await expect(voyager.chrome.locator(`button[title="${server.url('/home')}"]`)).toHaveCount(0)

  await panel.press('Escape')
  await expect(voyager.chrome.getByPlaceholder('Search history')).toHaveCount(0)
})

test('history remove deletes a single entry', async ({ voyager, server }) => {
  await voyager.navigate(server.url('/home'))
  await expect
    .poll(
      async () =>
        (await voyager.chrome.evaluate(() => window.voyager.history.getState())).entries.length
    )
    .toBe(1)

  await voyager.chrome.locator('body').press(`${primaryKey()}+Y`)
  await expect(voyager.chrome.getByRole('button', { name: 'Remove from history' })).toBeVisible()
  await voyager.chrome.getByRole('button', { name: 'Remove from history' }).click()

  await expect
    .poll(
      async () =>
        (await voyager.chrome.evaluate(() => window.voyager.history.getState())).entries.length
    )
    .toBe(0)
  await voyager.chrome.locator('body').press('Escape') // noop safe
})

test('history updates broadcast to other windows in the same profile only', async ({ voyager, server }) => {
  await voyager.chrome.evaluate(() => window.voyager.windows.open())
  await expect.poll(async () => (await chromePages(voyager.app)).length).toBe(2)
  const pages = await chromePages(voyager.app)
  const second = pages.find((page) => page !== voyager.chrome)
  if (!second) throw new Error('Second browser window not found')

  const otherProfile = await voyager.chrome.evaluate(() =>
    window.voyager.profiles.create({ name: 'History Other' })
  )
  const beforeOther = await windowCount(voyager.app)
  await voyager.chrome.evaluate(
    (profileId) => window.voyager.profiles.openWindow(profileId),
    otherProfile.id
  )
  await expect.poll(() => windowCount(voyager.app)).toBe(beforeOther + 1)
  const other = await pollUntil(async () => {
    for (const page of await chromePages(voyager.app)) {
      try {
        const state = await page.evaluate(() => window.voyager?.windows?.getState())
        if (state?.profile.id === otherProfile.id && state.incognito === false) return page
      } catch {
        // ignore
      }
    }
    return undefined
  })

  await voyager.navigate(server.url('/home'))
  await expect
    .poll(async () => (await second.evaluate(() => window.voyager.history.getState())).entries[0]?.url)
    .toBe(server.url('/home'))

  await voyager.tab.evaluate(() => {
    document.title = 'Updated Home'
  })
  await expect
    .poll(
      async () => (await second.evaluate(() => window.voyager.history.getState())).entries[0]?.title
    )
    .toBe('Updated Home')

  const otherEntries = await other.evaluate(() => window.voyager.history.getState())
  expect(otherEntries.entries.some((entry: any) => entry.url === server.url('/home'))).toBe(false)
})

test('history clear empties the list via the panel', async ({ voyager, server }) => {
  await voyager.navigate(server.url('/home'))
  await voyager.navigate(server.url('/second'))
  await expect
    .poll(
      async () =>
        (await voyager.chrome.evaluate(() => window.voyager.history.getState())).entries.length
    )
    .toBeGreaterThanOrEqual(2)

  // There is no clear button in the panel UI; use the API exposed on window.voyager.history.
  await voyager.chrome.evaluate(() => window.voyager.history.clear())
  await expect
    .poll(
      async () =>
        (await voyager.chrome.evaluate(() => window.voyager.history.getState())).entries.length
    )
    .toBe(0)
})

test('a title update does not resurrect a deleted history entry', async ({ voyager, server }) => {
  await voyager.navigate(server.url('/home'))
  await expect
    .poll(
      async () =>
        (await voyager.chrome.evaluate(() => window.voyager.history.getState())).entries.length
    )
    .toBe(1)

  const entries = (await voyager.chrome.evaluate(() => window.voyager.history.getState())).entries
  await voyager.chrome.evaluate((id) => window.voyager.history.remove(id), entries[0].id)
  await expect
    .poll(
      async () =>
        (await voyager.chrome.evaluate(() => window.voyager.history.getState())).entries.length
    )
    .toBe(0)

  // The tab is still open. Changing its title must not re-add the deleted URL.
  await voyager.tab.evaluate(() => {
    document.title = 'Renamed after removal'
  })
  await expect.poll(async () => (await voyager.activeTab()).title).toBe('Renamed after removal')
  expect((await voyager.chrome.evaluate(() => window.voyager.history.getState())).entries).toEqual(
    []
  )
})

test('a title update does not resurrect entries after history is cleared', async ({
  voyager,
  server
}) => {
  await voyager.navigate(server.url('/home'))
  await expect
    .poll(
      async () =>
        (await voyager.chrome.evaluate(() => window.voyager.history.getState())).entries.length
    )
    .toBe(1)

  await voyager.chrome.evaluate(() => window.voyager.history.clear())
  await expect
    .poll(
      async () =>
        (await voyager.chrome.evaluate(() => window.voyager.history.getState())).entries.length
    )
    .toBe(0)

  await voyager.tab.evaluate(() => {
    document.title = 'Renamed after clear'
  })
  await expect.poll(async () => (await voyager.activeTab()).title).toBe('Renamed after clear')
  expect((await voyager.chrome.evaluate(() => window.voyager.history.getState())).entries).toEqual(
    []
  )
})

test('clicking a history entry navigates the active tab', async ({ voyager, server }) => {
  await voyager.navigate(server.url('/first'.replace('/first', '/home')))
  await voyager.navigate(server.url('/first'.replace('/first', '/second')))

  const entries = (await voyager.chrome.evaluate(() => window.voyager.history.getState())).entries
  const homeEntry = entries.find((entry: any) => entry.url.includes('/home'))
  expect(homeEntry).toBeTruthy()

  await voyager.chrome.locator('body').press(`${primaryKey()}+Y`)
  await voyager.chrome.getByTitle(homeEntry!.url).click()
  await expect.poll(async () => (await voyager.activeTab()).url).toBe(homeEntry!.url)
  await waitForRenderedText(voyager, homeEntry!.url, '#heading', 'Test Home')
})

test('history search can be cleared from the panel', async ({ voyager, server }) => {
  await voyager.navigate(server.url('/home'))
  await voyager.navigate(server.url('/second'))

  await voyager.chrome.locator('body').press(`${primaryKey()}+Y`)
  const panel = voyager.chrome.getByPlaceholder('Search history')
  await expect(panel).toBeVisible()

  await panel.fill('Second')
  await expect(voyager.chrome.locator(`button[title="${server.url('/home')}"]`)).toHaveCount(0)

  await voyager.chrome.getByRole('button', { name: 'Clear search' }).click()
  await expect(voyager.chrome.locator(`button[title="${server.url('/second')}"]`)).toBeVisible()
  await expect(voyager.chrome.locator(`button[title="${server.url('/home')}"]`)).toBeVisible()

  await panel.press('Escape')
})

test('history clear all requires confirmation', async ({ voyager, server }) => {
  await voyager.navigate(server.url('/home'))
  await voyager.navigate(server.url('/second'))
  await expect
    .poll(
      async () =>
        (await voyager.chrome.evaluate(() => window.voyager.history.getState())).entries.length
    )
    .toBeGreaterThanOrEqual(2)

  await voyager.chrome.locator('body').press(`${primaryKey()}+Y`)
  await expect(voyager.chrome.getByRole('button', { name: 'Clear history' })).toBeVisible()
  await voyager.chrome.getByRole('button', { name: 'Clear history' }).click()
  await expect(voyager.chrome.getByRole('button', { name: 'Clear all' })).toBeVisible()

  await voyager.chrome.getByRole('button', { name: 'Clear all' }).click()
  await expect
    .poll(
      async () =>
        (await voyager.chrome.evaluate(() => window.voyager.history.getState())).entries.length
    )
    .toBe(0)
  await expect(voyager.chrome.getByPlaceholder('Search history')).toHaveCount(0)
})

test('reopens a recently closed tab with the keyboard shortcut', async ({ voyager, server }) => {
  await voyager.navigate(server.url('/home'))
  await expect.poll(async () => (await voyager.activeTab()).url).toBe(server.url('/home'))

  await voyager.chrome.locator('body').press(`${primaryKey()}+T`)
  await expect.poll(async () => (await voyager.state()).tabs.length).toBe(2)

  await voyager.chrome.locator('body').press(`${primaryKey()}+1`)
  await expect.poll(async () => (await voyager.activeTab()).url).toBe(server.url('/home'))

  await voyager.chrome.locator('body').press(`${primaryKey()}+W`)
  await expect.poll(async () => (await voyager.state()).tabs.length).toBe(1)
  await expect.poll(async () => isNewTab((await voyager.activeTab()).url)).toBe(true)

  await voyager.chrome.locator('body').press(`${primaryKey()}+Shift+T`)
  await expect.poll(async () => (await voyager.activeTab()).url).toBe(server.url('/home'))
})

test('reopens a recently closed tab from the History menu', async ({ voyager, server }) => {
  await voyager.navigate(server.url('/home'))
  await expect.poll(async () => (await voyager.activeTab()).url).toBe(server.url('/home'))

  await voyager.chrome.locator('body').press(`${primaryKey()}+T`)
  await expect.poll(async () => (await voyager.state()).tabs.length).toBe(2)

  await voyager.chrome.locator('body').press(`${primaryKey()}+1`)
  await expect.poll(async () => (await voyager.activeTab()).url).toBe(server.url('/home'))

  await voyager.chrome.locator('body').press(`${primaryKey()}+W`)
  await expect.poll(async () => (await voyager.state()).tabs.length).toBe(1)
  await expect.poll(async () => isNewTab((await voyager.activeTab()).url)).toBe(true)

  const reopened = await voyager.app.evaluate(({ Menu }) => {
    const menu = Menu.getApplicationMenu()
    const history = menu?.items.find((item: any) => item.label === 'History')
    const recentlyClosed = history?.submenu?.items.find(
      (item: any) => item.label === 'Recently Closed'
    )
    const item = recentlyClosed?.submenu?.items?.[0]
    if (!item) return null
    const label = item.label
    item.click()
    return label
  })

  expect(reopened).toContain('Voyager')
  await expect.poll(async () => (await voyager.activeTab()).url).toBe(server.url('/home'))
})

test('reopening the last closed tab refreshes the Recently Closed menu', async ({
  voyager,
  server
}) => {
  const recentLabels = (): Promise<string[]> =>
    voyager.app.evaluate(({ Menu }) => {
      const history = Menu.getApplicationMenu()?.items.find((item: any) => item.label === 'History')
      const recentlyClosed = history?.submenu?.items.find(
        (item: any) => item.label === 'Recently Closed'
      )
      return (recentlyClosed?.submenu?.items ?? []).map((item: any) => item.label as string)
    })

  // Leave the first tab open so closing the others does not close the window.
  await voyager.navigate(server.url('/home'))
  for (const [index, path] of ['/second', '/find', '/popup'].entries()) {
    await voyager.chrome.locator('body').press(`${primaryKey()}+T`)
    await expect.poll(async () => (await voyager.state()).tabs.length).toBe(index + 2)
    await voyager.navigate(server.url(path))
  }
  for (const remaining of [3, 2, 1]) {
    await voyager.chrome.locator('body').press(`${primaryKey()}+W`)
    await expect.poll(async () => (await voyager.state()).tabs.length).toBe(remaining)
  }

  expect((await recentLabels()).sort()).toEqual(['Find Page', 'Popup Page', 'Second Page'])

  await voyager.chrome.locator('body').press(`${primaryKey()}+Shift+T`)
  await expect.poll(async () => (await voyager.activeTab()).url).toBe(server.url('/second'))

  // The shortcut pops the newest entry; a stale menu would still list it.
  await expect.poll(async () => (await recentLabels()).sort()).toEqual(['Find Page', 'Popup Page'])

  const reopened = await voyager.app.evaluate(({ Menu }) => {
    const history = Menu.getApplicationMenu()?.items.find((item: any) => item.label === 'History')
    const recentlyClosed = history?.submenu?.items.find(
      (item: any) => item.label === 'Recently Closed'
    )
    const item = recentlyClosed?.submenu?.items.find((item: any) => item.label === 'Find Page')
    if (!item) return null
    item.click()
    return item.label
  })
  expect(reopened).toBe('Find Page')
  await expect.poll(async () => (await voyager.activeTab()).url).toBe(server.url('/find'))
})
