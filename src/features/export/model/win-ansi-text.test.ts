import { describe, expect, it } from 'vitest';
import { toWinAnsiText } from './win-ansi-text';

describe('toWinAnsiText', () => {
  it('keeps ASCII, Latin-1 and the WinAnsi extras', () => {
    const text = 'Plan de viaje: ñ á ü ç ß © ° “quotes” ‘a’ – — … € • ™';
    expect(toWinAnsiText(text)).toBe(text);
  });

  it('replaces characters the standard fonts cannot draw', () => {
    expect(toWinAnsiText('日本 ✈ →')).toBe('?? ? ?');
  });

  it('replaces emoji, dropping their modifiers and joiners', () => {
    expect(toWinAnsiText('Hi 👋🏽 ❤️ 🚀')).toBe('Hi ? ? ?');
    // One mark per person of a joined emoji.
    expect(toWinAnsiText('👨‍👩‍👧')).toBe('???');
  });

  it('keeps line breaks, expands tabs and drops other controls', () => {
    expect(toWinAnsiText('a\n\tb\u0000c\u0007')).toBe('a\n    bc');
  });
});
