/**
 * Electron main process. Starts the same Hono server the browser version
 * uses (on a random local port) and opens a window on it.
 *
 * Data lives in ~/Library/Application Support/Budgeter/budget.db.
 */
import path from 'node:path'
import { app, BrowserWindow, dialog, Menu, nativeTheme, shell, type MenuItemConstructorOptions } from 'electron'

import { startServer } from '../src/server/serve'
import { backupSqliteToFile } from '../src/server/services/database'

// Packaged: client + migrations are copied into Resources (see "build" in package.json).
// Unpackaged (`npm run electron`): use the project's folders.
const resources = app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '..')
const clientDir = app.isPackaged ? path.join(resources, 'client') : path.join(resources, 'dist', 'client')
const migrationsFolder = path.join(resources, 'drizzle')
const dbPath = process.env.BUDGET_DB_PATH ?? path.join(app.getPath('userData'), 'budget.db')

let server: Awaited<ReturnType<typeof startServer>> | undefined
let win: BrowserWindow | undefined

async function backupDatabase() {
  if (!server) return
  const stamp = new Date().toISOString().slice(0, 10)
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: 'Back up budget',
    defaultPath: path.join(app.getPath('documents'), `budget-backup-${stamp}.db`),
    filters: [{ name: 'SQLite database', extensions: ['db'] }],
  })
  if (canceled || !filePath) return
  try {
    // SQLite's online backup is safe while the app is running and produces a standalone .db file.
    await backupSqliteToFile(server.sqlite, filePath)
    dialog.showMessageBox({ type: 'info', message: 'Backup saved', detail: filePath })
  } catch (e) {
    dialog.showErrorBox('Backup failed', String(e))
  }
}

function buildMenu() {
  const template: MenuItemConstructorOptions[] = [
    { role: 'appMenu' },
    {
      label: 'File',
      submenu: [
        { label: 'Back Up Database…', accelerator: 'CmdOrCtrl+Shift+B', click: backupDatabase },
        { label: 'Show Data Folder', click: () => shell.showItemInFolder(dbPath) },
        { type: 'separator' },
        { role: 'close' },
      ],
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function createWindow(port: number) {
  win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 600,
    title: 'Budgeter',
    // Match the page background so there's no flash before the UI paints.
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0a0a0a' : '#ffffff',
    show: false,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 18 },
    webPreferences: { contextIsolation: true, sandbox: true },
  })
  const origin = `http://127.0.0.1:${port}`
  win.once('ready-to-show', () => win?.show())
  win.loadURL(origin)

  // Links to anywhere else open in the real browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(origin)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(origin)) {
      e.preventDefault()
      shell.openExternal(url)
    }
  })
  win.on('closed', () => (win = undefined))
}

app.whenReady().then(async () => {
  try {
    server = await startServer({ filename: dbPath, migrationsFolder, clientDir, auth: false })
  } catch (e) {
    dialog.showErrorBox('Budgeter could not start', String(e))
    app.quit()
    return
  }
  buildMenu()
  createWindow(server.port)

  app.on('activate', () => {
    if (!win && server) createWindow(server.port)
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => server?.close())
