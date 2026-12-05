# n-terminal

A Windows terminal built for working with [Claude Code](https://claude.com/claude-code), one that **renders Thai correctly**
(vowels above/below the line and tone marks never disappear or shift) and organizes terminals by project.

![Thai text rendered in n-terminal](docs/screenshots/phase0-t4-claude-paragraph.png)

## Why

Claude Code's UI (Ink) measures string widths itself. When a terminal counts the width of Thai combining marks differently,
the marks drift or vanish. Windows Terminal and VS Code's integrated terminal get this right; many other terminals don't.

n-terminal copies VS Code's terminal setup exactly (same `@xterm/xterm` and `node-pty` versions, same options, Unicode 11
widths, WebGL renderer with DOM fallback, ConPTY handling) and builds a project-oriented UI around it.
See [`docs/vscode-terminal-notes.md`](docs/vscode-terminal-notes.md) and [`docs/thai-test-results.md`](docs/thai-test-results.md).

## Features

- **Thai that renders like VS Code**: verified side by side with Claude Code input, long replies, cursor movement, backspace and resize.
- **Projects in a sidebar**: each project is a folder with its own terminals. Projects, terminals (title, last folder, shell)
  and colors are saved and come back on restart; restored shells start lazily when first shown.
- **Project groups**: create named, colored groups and drag projects into them.
- **Colors**: color projects, groups and individual tabs. A project's color is its
  [Peacock](https://marketplace.visualstudio.com/items?itemName=johnpapa.vscode-peacock) color (`peacock.color` in
  `.vscode/settings.json`), so it matches the project's VS Code window.
- **Open Claude here**: one click (or `Ctrl+Shift+L`) opens a terminal in the project folder and runs `claude`.
- **Remembers where you were**: the shell reports its folder on every prompt, so a terminal that `cd`s into `frontend/` reopens there.
- **Files**: browse a project's working tree and open files in tabs for quick edits (e.g. `.env`), with live reload when a
  file changes on disk.
- **Source control**: branch, ahead/behind, stage/unstage, commit, fetch/pull/push and side-by-side diffs per project (uses the `git` CLI).

## Requirements

- Windows 10 (build 18309+) or Windows 11
- [Node.js](https://nodejs.org/) 22.12 or newer (for building from source)
- [Git](https://git-scm.com/) on `PATH` (for the Source Control section)
- Optional: [PowerShell 7](https://github.com/PowerShell/PowerShell) (`pwsh`); Windows PowerShell 5.1 is used when it isn't installed
- Optional: [Claude Code](https://claude.com/claude-code) (`claude`) for the "Open Claude here" button

`node-pty` ships prebuilt binaries, so Visual Studio Build Tools are normally not needed.

## Getting started

```powershell
git clone https://github.com/atchari/n-terminal.git
cd n-terminal
npm install
npm run dev
```

| Command | What it does |
|---|---|
| `npm run dev` | Run in development mode (hot reload) |
| `npm run typecheck` | TypeScript checks (main + renderer) |
| `npm run lint` | ESLint |
| `npm run build` | Build and package an NSIS installer into `dist/` |
| `npm run icon` | Regenerate `build/icon.png` / `build/icon.ico` from the SVGs |

If `node-pty` fails to load after an Electron upgrade, run `npm run rebuild`.

## Keyboard shortcuts

| Key | Action |
|---|---|
| `Ctrl+T` | New terminal in the current project |
| `Ctrl+W` | Close tab |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next / previous tab |
| `Ctrl+Shift+C` / `Ctrl+Shift+V` or `Ctrl+V` | Copy / paste text (`Alt+V` is Claude Code's image paste) |
| `Ctrl+Shift+L` | Open Claude here |
| `Ctrl+B` | Toggle the sidebar |
| `Ctrl+S` | Save the open file |

`Ctrl+C` is sent to the shell as an interrupt (it does not copy).

## Project layout

```
src/
  main/       Electron main process: window, PTYs (node-pty/ConPTY), config, files, git
  preload/    contextBridge: the typed API the renderer may use
  renderer/   React UI: sidebar, tab bar, terminals (xterm.js), file editor and diffs (CodeMirror)
  shared/     Types shared by main and renderer
build/        App icons
docs/         Design notes and Thai rendering test results
scripts/      Icon generator
```

The renderer runs with `contextIsolation`, `sandbox` and no Node integration; file and git access is limited to the
project folders shown in the sidebar. Settings and projects are stored in `%APPDATA%\n-terminal\config.json`.

`AGENTS.md` holds the design rules and decisions used while building this project with coding agents.

## ภาษาไทย

n-terminal คือเทอร์มินัลบน Windows สำหรับใช้งาน Claude Code ที่แสดง**สระบน สระล่าง และวรรณยุกต์ภาษาไทยได้ถูกต้อง**
(ตั้งค่า xterm.js แบบเดียวกับ terminal ใน VS Code) จัดแท็บตามโฟลเดอร์โปรเจกต์ จัดกลุ่มโปรเจกต์ได้ ใส่สีได้
และจำโปรเจกต์กับเทอร์มินัลไว้ให้เมื่อเปิดใหม่

## Credits

Created by **Atchari Wacheesat**.

Terminal setup adapted from [Visual Studio Code](https://github.com/microsoft/vscode) (MIT); see
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md). Built with [Electron](https://www.electronjs.org/),
[xterm.js](https://xtermjs.org/), [node-pty](https://github.com/microsoft/node-pty), [React](https://react.dev/),
[Zustand](https://github.com/pmndrs/zustand) and [CodeMirror](https://codemirror.net/).

## License

[MIT](LICENSE) © 2026 Atchari Wacheesat
