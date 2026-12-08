import { describe, it, expect } from 'vitest';
import { route } from '../src/router.js';

describe('route', () => {
  it('defaults to scan', () => {
    expect(route('')).toEqual({ view: 'scan', params: {} });
    expect(route('#/')).toEqual({ view: 'scan', params: {} });
  });
  it('parses card id and variant', () => {
    expect(route('#/card/swsh3-136?variant=reverse-holofoil')).toEqual({
      view: 'card',
      params: { id: 'swsh3-136', variant: 'reverse-holofoil' },
    });
  });
  it('decodes search query', () => {
    expect(route('#/search?q=pikachu%20025').params.q).toBe('pikachu 025');
  });
  it('routes #/vault to the vault view and keeps #/portfolio working', () => {
    expect(route('#/vault')).toEqual({ view: 'vault', params: {} });
    expect(route('#/portfolio')).toEqual({ view: 'vault', params: {} });
  });
  it('parses center and portfolio', () => {
    expect(route('#/center/sv1-25')).toEqual({ view: 'center', params: { id: 'sv1-25' } });
    expect(route('#/portfolio').view).toBe('vault');
  });
  it('unknown routes fall back to scan', () => {
    expect(route('#/nope')).toEqual({ view: 'scan', params: {} });
  });
  it('falls back to scan on a malformed percent escape', () => {
    expect(route('#/card/%E0%A4%A')).toEqual({ view: 'scan', params: {} });
  });
});

describe('sealed route', () => {
  it('routes a sealed product page', () => {
    expect(route('#/sealed/517045')).toEqual({ view: 'sealed', params: { id: '517045' } });
  });
});
