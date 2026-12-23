import { app, Menu, type BrowserWindow, type MenuItemConstructorOptions } from 'electron'
import { basename } from 'node:path'
import { PALETTES, type MenuCommand, type Palette } from '../shared/types'
import { settings } from './store'
import { openExternal, REPOSITORY } from './windows'

export const buildMenu = (getWindow: () => BrowserWindow | null, openPath: (path: string) => void): void => {
  const mac = process.platform === 'darwin'
  const item = (label: string, command: MenuCommand, accelerator?: string, extra: MenuItemConstructorOptions = {}): MenuItemConstructorOptions => ({
    label, accelerator, click: () => getWindow()?.webContents.send('menu', command), ...extra
  })
  const line: MenuItemConstructorOptions = { type: 'separator' }

  const template: MenuItemConstructorOptions[] = [
    ...(mac ? [{
      label: app.name,
      submenu: [
        { role: 'about', label: `Über ${app.name}` }, line,
        { role: 'hide', label: `${app.name} ausblenden` }, { role: 'hideOthers', label: 'Andere ausblenden' }, { role: 'unhide', label: 'Alle einblenden' }, line,
        { role: 'quit', label: `${app.name} beenden` }
      ]
    } as MenuItemConstructorOptions] : []),
    {
      label: 'Datei',
      submenu: [
        item('Neue Präsentation', 'new', 'CmdOrCtrl+N'),
        item('Öffnen …', 'open', 'CmdOrCtrl+O'),
        item('Ordner öffnen …', 'open-folder', 'CmdOrCtrl+Shift+O'),
        {
          label: 'Zuletzt benutzt',
          enabled: settings.recent.length > 0,
          submenu: settings.recent.map((path) => ({ label: basename(path), sublabel: path, toolTip: path, click: () => openPath(path) }))
        },
        line,
        item('Speichern', 'save', 'CmdOrCtrl+S'),
        item('Speichern unter …', 'save-as', 'CmdOrCtrl+Shift+S'),
        item('Automatisch speichern', 'toggle-autosave', undefined, { type: 'checkbox', checked: settings.autoSave }),
        line,
        item('Exportieren …', 'export', 'CmdOrCtrl+E'),
        item('Theme hinzufügen …', 'add-theme'),
        line,
        item('Tab schließen', 'close-tab', 'CmdOrCtrl+W'),
        ...(mac ? [] : [line, { role: 'quit', label: 'Beenden' } as MenuItemConstructorOptions])
      ]
    },
    {
      label: 'Bearbeiten',
      submenu: [
        // Undo is handled by the editor itself, which knows the history of each tab.
        { role: 'undo', label: 'Rückgängig' }, { role: 'redo', label: 'Wiederholen' }, line,
        { role: 'cut', label: 'Ausschneiden' }, { role: 'copy', label: 'Kopieren' }, { role: 'paste', label: 'Einfügen' }, { role: 'selectAll', label: 'Alles auswählen' }, line,
        item('Suchen und ersetzen', 'find', 'CmdOrCtrl+F')
      ]
    },
    {
      label: 'Einfügen',
      submenu: [
        item('Neue Folie', 'new-slide', 'CmdOrCtrl+Enter'),
        item('Zwei Spalten', 'columns', 'CmdOrCtrl+Alt+2'),
        item('Sprechernotiz', 'note', 'CmdOrCtrl+Alt+N'),
        item('Bild …', 'image', 'CmdOrCtrl+Alt+I'),
        item('Diagramm …', 'diagram', 'CmdOrCtrl+Alt+D')
      ]
    },
    {
      label: 'Darstellung',
      submenu: [
        item('Dateien', 'toggle-files', 'CmdOrCtrl+1'),
        item('Folienübersicht', 'toggle-slides', 'CmdOrCtrl+2'),
        item('Vorschau', 'toggle-preview', 'CmdOrCtrl+3'),
        item('Marp-Einstellungen', 'toggle-panel', 'CmdOrCtrl+4'),
        line,
        item('HTML-Tags kompakt', 'toggle-html', undefined, { type: 'checkbox', checked: settings.compactHtml }),
        line,
        item('Schrift größer', 'font-bigger', 'CmdOrCtrl+Plus'),
        item('Schrift kleiner', 'font-smaller', 'CmdOrCtrl+-'),
        item('Schrift zurücksetzen', 'font-reset', 'CmdOrCtrl+0'),
        line,
        {
          label: 'Erscheinungsbild',
          submenu: ([['Wie System', 'system'], ['Hell', 'light'], ['Dunkel', 'dark']] as const).map(([label, value]) =>
            item(label, `appearance-${value}`, undefined, { type: 'radio', checked: settings.appearance === value }))
        },
        {
          label: 'Farbwelt',
          submenu: (Object.keys(PALETTES) as Palette[]).map((name) =>
            item(PALETTES[name], `palette-${name}`, undefined, { type: 'radio', checked: settings.palette === name }))
        },
        line,
        { role: 'togglefullscreen', label: 'Vollbild' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools', label: 'Entwicklerwerkzeuge' } as MenuItemConstructorOptions])
      ]
    },
    {
      label: 'Präsentation',
      submenu: [
        item('Präsentieren', 'present', 'F5'),
        item('Mit Referentenansicht', 'present-notes', 'Shift+F5')
      ]
    },
    {
      label: 'Fenster',
      submenu: [
        item('Nächster Tab', 'next-tab', 'Ctrl+Tab'), item('Vorheriger Tab', 'prev-tab', 'Ctrl+Shift+Tab'), line,
        { role: 'minimize', label: 'Minimieren' },
        ...(mac ? [{ role: 'front', label: 'Alle nach vorne bringen' } as MenuItemConstructorOptions] : [])
      ]
    },
    {
      role: 'help',
      label: 'Hilfe',
      submenu: [
        { label: `${app.name} auf GitHub`, click: () => openExternal(REPOSITORY) },
        // On macOS this entry is in the app menu.
        ...(mac ? [] : [{ role: 'about', label: `Über ${app.name}` } as MenuItemConstructorOptions])
      ]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
