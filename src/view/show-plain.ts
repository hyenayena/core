import {spawnSync} from 'node:child_process';

export const SHOW_COPIED_HINT = 'Ctrl+X shows it to select';

/**
 * Prints the text on the plain terminal (no mouse capture, the terminal's own wrapping) and waits for Enter.
 * Copying goes through OSC 52, which some terminals ignore (macOS Terminal, many over ssh): selecting there always works.
 */
export function showPlain(text: string, out: {write: (s: string) => unknown} = process.stdout): void {
	out.write(`\n${text}\n\n`);
	spawnSync('sh', ['-c', 'printf "%s" "$1"; IFS= read -r _', 'sh', 'Select the text with the mouse and copy it (Cmd+C on a Mac), then press Enter to go back '], {stdio: 'inherit'});
}
