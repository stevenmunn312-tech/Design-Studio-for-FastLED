import { analogPinLevelCpp, digitalReadCpp, inputPinModeCpp } from '../hardwarePins'
import { joystickDeadzone } from '../../state/peripherals/joystick'

/**
 * Two potentiometer axes and a push switch. Each axis is read as a level from
 * 0 to 1, like PotInput: the controller's own analog pin over the board's full
 * scale, or a channel of an external ADC. It is centred on half scale so 0 is
 * the stick at rest, with the dead zone taken out and the rest rescaled to
 * reach -1 and 1. The switch pulls SW to ground, so it reads LOW when pressed;
 * it may sit on a GPIO expander, which sets its own pull-up.
 */
export const JOYSTICK_HELPER_CPP: readonly string[] = [
  '// Joystick axis: a 0..1 level to -1..1 with a dead zone around the centre.',
  'static float _joyAxis(float level, float dead) {',
  '  float v = level * 2.0f - 1.0f;',
  '  float a = fabsf(v);',
  '  if (a <= dead) return 0.0f;',
  '  float s = (a - dead) / (1.0f - dead);',
  '  if (s > 1.0f) s = 1.0f;',
  '  return v < 0.0f ? -s : s;',
  '}',
]

export function joystickSetupCpp(props: Record<string, unknown>): string[] {
  const mode = inputPinModeCpp(props.swPin, 25, true)
  return mode ? [`  ${mode}`] : []
}

export function joystickLoopCpp(
  props: Record<string, unknown>,
  local: (port: 'x' | 'y' | 'pressed') => string,
): string[] {
  const dead = joystickDeadzone(props.deadzone).toFixed(3)
  const x = analogPinLevelCpp(props.xPin, 32)
  const y = analogPinLevelCpp(props.yPin, 33)
  return [
    // The board's full scale, once, when either axis is on the controller.
    ...(x.prelude.length > 0 ? x.prelude : y.prelude),
    `  float ${local('x')} = _joyAxis(${x.level}, ${dead}f);`,
    `  float ${local('y')} = _joyAxis(${y.level}, ${dead}f);`,
    `  bool ${local('pressed')} = ${digitalReadCpp(props.swPin, 25)} == LOW;`,
  ]
}
