import type { ShellKind } from '../shared/types';

/**
 * Minimal shell integration: make the shell report its working directory with OSC 9;9 (the
 * sequence Windows Terminal uses) every time the prompt is drawn, so tabs can remember where
 * they were. Nothing here changes how text is rendered.
 */

// Wraps whatever prompt the user's profile defined (oh-my-posh etc. keep working).
const POWERSHELL_SCRIPT = `
if (-not $Global:__NTermPromptWrapped) {
  $Global:__NTermPromptWrapped = $true
  $Global:__NTermOriginalPrompt = $function:prompt
  function Global:prompt {
    $out = & $Global:__NTermOriginalPrompt
    $loc = $ExecutionContext.SessionState.Path.CurrentLocation
    if ($loc.Provider.Name -eq 'FileSystem') {
      "$([char]27)]9;9;\`"$($loc.ProviderPath)\`"$([char]27)\\" + $out
    } else {
      $out
    }
  }
}
`;

export interface ShellLaunch {
  args: string[];
  env: Record<string, string>;
}

export function shellIntegration(kind: ShellKind, isPowerShell: boolean, env: Record<string, string>): ShellLaunch {
  if (isPowerShell) {
    // Same pattern as VS Code (-noexit -command ...). -EncodedCommand avoids command-line quoting
    // issues and is not subject to the script execution policy. The user's profile still loads first.
    const encoded = Buffer.from(POWERSHELL_SCRIPT, 'utf16le').toString('base64');
    return { args: ['-NoExit', '-EncodedCommand', encoded], env };
  }
  if (kind === 'cmd') {
    // $e = ESC, $P = current drive and path.
    return { args: [], env: { ...env, PROMPT: `$e]9;9;$P$e\\${env['PROMPT'] ?? '$P$G'}` } };
  }
  return { args: [], env };
}
