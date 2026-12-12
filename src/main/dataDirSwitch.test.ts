import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dataDirFromArgv } from './dataDirSwitch';

const ABS = resolve('/tmp/lekka-e2e');

describe('dataDirFromArgv', () => {
  it('is null when the switch is absent', () => {
    expect(dataDirFromArgv(['Lekka.exe', '--some-other'])).toBeNull();
  });

  it('returns an absolute folder', () => {
    expect(dataDirFromArgv(['Lekka.exe', `--data-dir=${ABS}`])).toBe(ABS);
  });

  it('strips surrounding quotes', () => {
    expect(dataDirFromArgv([`--data-dir="${ABS}"`])).toBe(ABS);
  });

  it('normalizes the path', () => {
    expect(dataDirFromArgv([`--data-dir=${join(ABS, 'x', '..')}`])).toBe(ABS);
  });

  it('ignores a relative path so data never lands in the working directory', () => {
    expect(dataDirFromArgv(['--data-dir=relative/folder'])).toBeNull();
    expect(dataDirFromArgv(['--data-dir=.'])).toBeNull();
  });

  it('ignores an empty value', () => {
    expect(dataDirFromArgv(['--data-dir='])).toBeNull();
    expect(dataDirFromArgv(['--data-dir=  '])).toBeNull();
  });
});
