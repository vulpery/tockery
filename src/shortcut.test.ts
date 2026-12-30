import { expect, test } from 'vitest';
import { readShortcut, shortcutLabel } from './shortcut';

const press = (code: string, key: string, held: object = { ctrlKey: true, altKey: true }) => ({ code, key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...held });

test('follows the printed letter on Windows and Linux and the physical key on macOS', () => {
  expect(readShortcut(press('KeyY', 'z'), false)).toBe('Control+Alt+KeyZ');
  expect(readShortcut(press('KeyY', 'z'), true)).toBe('Control+Alt+KeyY');
  expect(readShortcut(press('KeyE', '€'), false)).toBe('Control+Alt+KeyE');
});
test('waits for a modifier and a supported key', () => {
  expect(readShortcut(press('ControlLeft', 'Control'), false)).toBeNull();
  expect(readShortcut(press('KeyT', 'T', { shiftKey: true }), false)).toBeNull();
  expect(readShortcut(press('Tab', 'Tab'), false)).toBeNull();
});
test('shows readable names', () => {
  expect(shortcutLabel('Control+Alt+Shift+Space', false)).toBe('Strg + Alt + Umschalt + Leertaste');
  expect(shortcutLabel('Super+Digit1', false)).toBe('Win + 1');
});
