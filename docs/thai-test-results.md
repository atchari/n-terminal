# Thai test results (Phase 0)

## Environment

| Item | Value |
|---|---|
| Date | 2026-12-03 |
| Windows build | 26300 |
| Electron | 45.6.0 |
| `@xterm/xterm` | 6.1.0-beta.337 |
| `@xterm/addon-unicode11` | 0.10.0-beta.331 (active unicode version `11`) |
| `@xterm/addon-webgl` | 0.20.0-beta.330 |
| `node-pty` | 1.2.0-beta.18 (N-API prebuild) |
| ConPTY | bundled conpty.dll 1.25.260303002 (`useConptyDll: true`, same as VS Code default) |
| Renderer in use | WebGL (`auto`); DOM fallback also verified |
| Shell | Windows PowerShell 5.1 (pwsh 7 not installed → automatic fallback) |
| Font | `Consolas, 'Courier New', monospace` 14px, lineHeight 1, Thai via Windows font fallback |
| Compared against | VS Code 1.148.0 |

All xterm options are VS Code's values; nothing has been changed away from them.

## Results

| # | Case | Result | Notes |
|---|---|---|---|
| T1 | Type `ที่บ้านทำตัวไม่ถูก` in Claude Code | ⏳ manual | |
| T2 | `ทำงาน ดำน้ำ` + ← → | ⏳ manual | |
| T3 | Backspace across `ที่` | ⏳ manual | |
| T4 | Long Thai paragraph from Claude | ⏳ manual | Automated pre-check: a 300+ char Thai line from `Write-Host` wraps at the right edge (158 cols), no overlap |
| T5 | `echo สวัสดีครับ ภาษาไทย` in pwsh | ✅ automated (WebGL + DOM) | Every mark sits on its base consonant; needs a side-by-side look vs Windows Terminal |
| T6 | Resize with Thai on screen | ⏳ manual | |
| T7 | Side-by-side with VS Code terminal | ⏳ manual | See observation below |

Screenshots: [WebGL](screenshots/phase0-t5-webgl.png), [DOM](screenshots/phase0-t5-dom.png).

Automated checks were done with the dev-only smoke mode (`$env:THAITERM_SMOKE = "<png path>"; npm start`), which types a
Thai `echo` into the shell, saves a screenshot and quits.

### Observation to check in T7

`ำ` (U+0E33, width 1) is drawn squeezed into a single cell (looks a bit like `่า` compressed), in both WebGL and DOM
renderers. That is what `rescaleOverlappingGlyphs: true` does to a glyph wider than one cell, and VS Code uses the same
setting, so VS Code should look identical. If it does **not**, record it here before changing anything.

## How to debug on a real machine

The status bar shows the renderer actually in use, the size, versions and which ConPTY is used. Switches (saved to
`%APPDATA%\ThaiTerm\config.json`, terminal restarts on change):

- `renderer`: auto / webgl / dom
- `lineHeight`
- `conpty.dll`: bundled (VS Code default) vs Windows inbox ConPTY
