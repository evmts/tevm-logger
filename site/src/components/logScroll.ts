import type { LogLine } from './LogStream'

type Viewport = Pick<HTMLElement, 'scrollTop' | 'scrollHeight' | 'clientHeight'>

// Keep the reader's rows intact even when the rolling buffer evicts the oldest entry.
export function pausedOutput(view: Viewport, visible: LogLine[]) {
	return view.scrollHeight - view.clientHeight - view.scrollTop <= 1 ? null : visible
}

export function followOutput(view: Viewport, paused: LogLine[] | null) {
	if (!paused) view.scrollTop = view.scrollHeight
}
