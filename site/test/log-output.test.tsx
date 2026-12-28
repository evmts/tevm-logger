import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { LogLineRow } from '../src/components/LogStream'
import { followOutput, pausedOutput } from '../src/components/logScroll'

test('the playground renders a JSON record that preserves the name and message', () => {
	const line = { level: 'info', time: 123, pid: 42, name: 'node "A"', msg: 'C:\\new\\test\n"hello"' } as const
	const markup = renderToStaticMarkup(<LogLineRow line={line} />)
	const json = markup
		.split('class="tevm-log-json">')[1]
		.replace(/<[^>]*>/g, '')
		.replaceAll('&quot;', '"')
	expect(JSON.parse(json)).toEqual({ ...line, level: 30 })
})

test('wrapped output follows new records until the reader scrolls up, then resumes at the latest record', () => {
	const view = { clientHeight: 352, scrollHeight: 352, scrollTop: 0 }
	const lines = Array.from({ length: 15 }, (_, time) => ({
		level: 'info' as const,
		name: 'node',
		msg: 'wrapped '.repeat(40) + time,
		time,
		pid: 42,
	}))
	const following = pausedOutput(view, lines)
	view.scrollHeight += 180
	followOutput(view, following)
	expect(view.scrollTop).toBeGreaterThanOrEqual(view.scrollHeight - view.clientHeight)
	view.scrollTop = 50
	const paused = pausedOutput(view, lines)
	const next = [...lines.slice(1), { ...lines[0], msg: 'latest' }]
	followOutput(view, paused)
	expect(view.scrollTop).toBe(50)
	expect((paused ?? next)[0]).toBe(lines[0])
	view.scrollTop = view.scrollHeight - view.clientHeight - 0.5
	expect(pausedOutput(view, lines)).toBeNull()
	view.scrollHeight += 230
	followOutput(view, null)
	expect(view.scrollTop).toBeGreaterThanOrEqual(view.scrollHeight - view.clientHeight)
})
