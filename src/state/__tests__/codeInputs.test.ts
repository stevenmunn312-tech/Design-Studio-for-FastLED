import { describe, expect, it } from 'vitest'
import { codeInputNames } from '../codeInputs'

describe('codeInputNames', () => {
  it('binds both inputs when Global names neither', () => {
    expect(codeInputNames('uint8_t hue = 0;')).toEqual(['a', 'b'])
  })

  it('leaves a name the Global section declares to the user', () => {
    expect(codeInputNames('int a = 0;')).toEqual(['b'])
  })

  it('does not read a digit separator as the start of a char literal', () => {
    // The quote in 1'000 used to swallow everything up to the next quote,
    // hiding the user's own `a` so the input was bound over it.
    expect(codeInputNames("long n = 1'000; int a = 0; char c = 'x';")).toEqual(['b'])
    expect(codeInputNames("uint32_t m = 0xFF'FF; float b = 1; char c = 'y';")).toEqual(['a'])
  })

  it('still ignores names inside char and string literals', () => {
    expect(codeInputNames("char c = 'a'; const char* s = \"b\";")).toEqual(['a', 'b'])
  })
})
