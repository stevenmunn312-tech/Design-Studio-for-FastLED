import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const tokens = readFileSync(resolve(process.cwd(), 'src/themes/tokens.css'), 'utf8')

describe('the reduced-motion override', () => {
  it('stops infinite animations instead of repeating them every millisecond', () => {
    const rule = /\[data-reduced-motion\] \* \{([^}]*)\}/.exec(tokens)?.[1] ?? ''
    expect(rule).toContain('animation-duration: 1ms !important')
    expect(rule).toContain('animation-iteration-count: 1 !important')
  })
})
