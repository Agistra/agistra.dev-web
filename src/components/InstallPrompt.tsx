import { INSTALL_PROMPT, copyInstallPrompt } from '../data/install-prompt.mjs';
import CopyBlock from './CopyBlock';

/** The install prompt in a code block with a copy button. */
export default function InstallPrompt() {
	return (
		<CopyBlock
			label="Install prompt"
			text={INSTALL_PROMPT}
			buttonLabel="Copy prompt"
			copiedMessage="Prompt copied to the clipboard"
			copy={copyInstallPrompt}
		/>
	);
}
