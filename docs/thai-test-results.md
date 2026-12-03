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

**Phase 0 gate: passed** (T1–T6 pass, T7 waived by the owner).

| # | Case | Result | Notes |
|---|---|---|---|
| T1 | Type `ที่บ้านทำตัวไม่ถูก` in Claude Code | ✅ Noom | Marks on their base consonants, no gaps ([screenshot](screenshots/phase0-t1-claude-input.png)) |
| T2 | `ทำงาน ดำน้ำ` + ← → | ✅ Noom | Cursor does not jump; ำ takes 1 cell |
| T3 | Backspace across `ที่` | ✅ Noom | Deleted cleanly |
| T4 | Long Thai paragraph from Claude | ✅ Noom | ~300-word reply wraps at the right edge, nothing overlaps ([screenshot](screenshots/phase0-t4-claude-paragraph.png)) |
| T5 | `echo สวัสดีครับ ภาษาไทย` in pwsh | ✅ automated (WebGL + DOM) | Every mark sits on its base consonant; needs a side-by-side look vs Windows Terminal |
| T6 | Resize with Thai on screen | ✅ Noom | Reflows correctly |
| T7 | Side-by-side with VS Code terminal | ➖ skipped | Owner decided T7 is not needed (2026-12-03); T1–T6 pass |

Screenshots: [WebGL](screenshots/phase0-t5-webgl.png), [DOM](screenshots/phase0-t5-dom.png).

Automated checks were done with the dev-only smoke mode (`$env:NTERM_SMOKE = "<png path>"; npm start`), which types a
Thai `echo` into the shell, saves a screenshot and quits.

### Observations to check in T7

`ำ` (U+0E33, width 1) is drawn squeezed into a single cell (looks a bit like `่า` compressed), in both WebGL and DOM
renderers. That is what `rescaleOverlappingGlyphs: true` does to a glyph wider than one cell, and VS Code uses the same
setting, so VS Code should look identical. If it does **not**, record it here before changing anything.

In the T4 screenshot, narrow Thai glyphs such as `เ` leave visible space in their cell (e.g. `ทุกเ ช้า`). Consolas has
no Thai, so Windows falls back to a proportional Thai font and each glyph is centred in a fixed-width cell. This is a
look, not a width bug (cursor/wrapping are correct); VS Code with the same font should look the same. A Thai-capable
monospace font in `fontFamily` would fix it once the settings UI exists.

## Other checks

- Claude Code image paste: **Alt+V** works ([screenshot](screenshots/phase0-image-paste.png)) after removing Electron's
  default application menu, whose hidden `&View` mnemonic swallowed Alt+V. Text paste is Ctrl+Shift+V.

## How to debug on a real machine

The status bar shows the renderer actually in use, the size, versions and which ConPTY is used. Switches (saved to
`%APPDATA%\n-terminal\config.json`, terminal restarts on change):

- `renderer`: auto / webgl / dom
- `lineHeight`
- `conpty.dll`: bundled (VS Code default) vs Windows inbox ConPTY
