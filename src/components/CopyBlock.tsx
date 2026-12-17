import { useEffect, useState } from 'react';

type CopyState = 'idle' | 'copied' | 'error';

interface Props {
	/** Small label in the bar, e.g. "Install prompt". */
	label: string;
	/** The exact text shown and copied. */
	text: string;
	/** Visible name of the copy button, e.g. "Copy prompt". */
	buttonLabel: string;
	/** Read out when the copy worked, e.g. "Prompt copied to the clipboard". */
	copiedMessage: string;
	/** Puts the text on the clipboard; resolves true when it worked. */
	copy: (clipboard: { writeText: (text: string) => Promise<void> }) => Promise<boolean>;
}

/**
 * A code block with a copy button. The text is plain text in the server-rendered
 * HTML, so it is selectable and readable without JavaScript. The button only
 * appears once the island has hydrated, so a visitor without JavaScript never
 * sees a dead button.
 */
export default function CopyBlock({ label, text, buttonLabel, copiedMessage, copy }: Props) {
	const [ready, setReady] = useState(false);
	const [copyState, setCopyState] = useState<CopyState>('idle');

	useEffect(() => setReady(true), []);

	async function handleCopy() {
		const ok = await copy(navigator.clipboard);
		setCopyState(ok ? 'copied' : 'error');
		setTimeout(() => setCopyState('idle'), 2000);
	}

	return (
		<div className="install-prompt">
			<div className="install-prompt__bar">
				<span className="install-prompt__label">{label}</span>
				{ready && (
					<button type="button" className="install-prompt__copy" onClick={handleCopy}>
						{copyState === 'copied'
							? 'Copied!'
							: copyState === 'error'
								? 'Copy failed: select the text instead'
								: buttonLabel}
					</button>
				)}
				<span className="install-prompt__status" role="status" aria-live="polite">
					{copyState === 'copied' ? copiedMessage : ''}
				</span>
			</div>
			<pre className="install-prompt__code">
				<code>{text}</code>
			</pre>
		</div>
	);
}
