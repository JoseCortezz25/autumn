import { describe, expect, it } from 'vitest';
import {
  calloutBodyText,
  parseCalloutMarker,
  replaceCalloutMarkerLine,
  serializeCalloutMarker
} from './callout';

describe('parseCalloutMarker', () => {
  it('reads the color and icon of a valid marker', () => {
    expect(parseCalloutMarker('> [!callout blue lightbulb]')).toEqual({
      color: 'blue',
      icon: 'lightbulb'
    });
    expect(parseCalloutMarker('> [!callout pink pin]')).toEqual({
      color: 'pink',
      icon: 'pin'
    });
  });

  it('defaults unknown or missing values slot by slot', () => {
    expect(parseCalloutMarker('> [!callout orange star]')).toEqual({
      color: 'gray',
      icon: 'star'
    });
    expect(parseCalloutMarker('> [!callout blue rocket]')).toEqual({
      color: 'blue',
      icon: 'info'
    });
    expect(parseCalloutMarker('> [!callout]')).toEqual({
      color: 'gray',
      icon: 'info'
    });
    expect(parseCalloutMarker('> [!callout green]')).toEqual({
      color: 'green',
      icon: 'info'
    });
  });

  it('accepts uppercase values and extra spacing', () => {
    expect(parseCalloutMarker('> [!CALLOUT  Blue   Check ]  ')).toEqual({
      color: 'blue',
      icon: 'check'
    });
  });

  it('returns null when the line is not a callout marker', () => {
    expect(parseCalloutMarker('> plain quote')).toBeNull();
    expect(parseCalloutMarker('[!callout blue pin]')).toBeNull();
    expect(parseCalloutMarker('> [!callout blue pin] trailing')).toBeNull();
    expect(parseCalloutMarker('> [!note blue pin]')).toBeNull();
    expect(parseCalloutMarker('> [!callout blue pin')).toBeNull();
  });
});

describe('serializeCalloutMarker', () => {
  it('writes the canonical marker', () => {
    expect(serializeCalloutMarker({ color: 'purple', icon: 'warning' })).toBe(
      '[!callout purple warning]'
    );
  });
});

describe('replaceCalloutMarkerLine', () => {
  it('replaces only the marker line and keeps the body', () => {
    const source = '> [!callout gray info]\n> First **line**\n> Second';
    expect(
      replaceCalloutMarkerLine(source, { color: 'green', icon: 'check' })
    ).toBe('> [!callout green check]\n> First **line**\n> Second');
  });

  it('keeps the quote prefix of the marker line', () => {
    expect(
      replaceCalloutMarkerLine('>[!callout]', {
        color: 'yellow',
        icon: 'star'
      })
    ).toBe('>[!callout yellow star]');
  });

  it('returns the source unchanged when the first line is not a marker', () => {
    const source = '> quote\n> [!callout blue pin]';
    expect(
      replaceCalloutMarkerLine(source, { color: 'blue', icon: 'pin' })
    ).toBe(source);
  });
});

describe('calloutBodyText', () => {
  it('drops the marker and strips the leading quote prefix', () => {
    expect(
      calloutBodyText('> [!callout blue info]\n> one\n>two\n>  three')
    ).toBe('one\ntwo\n three');
  });

  it('keeps the lines of a source without a marker', () => {
    expect(calloutBodyText('> one\n> two')).toBe('one\ntwo');
  });

  it('returns an empty body for a marker alone', () => {
    expect(calloutBodyText('> [!callout gray info]')).toBe('');
  });
});
