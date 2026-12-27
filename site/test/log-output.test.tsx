import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { LogLineRow } from '../src/components/LogStream'

test('the playground renders a JSON record that preserves the name and message', () => {
	const line = { level: 'info', time: 123, pid: 42, name: 'node "A"', msg: 'C:\\new\\test\n"hello"' } as const
	const markup = renderToStaticMarkup(<LogLineRow line={line} />)
	const json = markup
		.split('class="tevm-log-json">')[1]
		.replace(/<[^>]*>/g, '')
		.replaceAll('&quot;', '"')
	expect(JSON.parse(json)).toEqual({ ...line, level: 30 })
})
