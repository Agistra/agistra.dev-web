import CopyBlock from './CopyBlock';

async function copyCommand(clipboard: { writeText: (text: string) => Promise<void> }, command: string) {
	try {
		await clipboard.writeText(command);
		return true;
	} catch {
		return false;
	}
}

/** One command in a code block with its own copy button. */
export default function CommandBlock({ command }: { command: string }) {
	return (
		<CopyBlock
			label="Command"
			text={command}
			buttonLabel="Copy command"
			copiedMessage="Command copied to the clipboard"
			copy={(clipboard) => copyCommand(clipboard, command)}
		/>
	);
}
