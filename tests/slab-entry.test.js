import { describe, it, expect, vi } from 'vitest';
import { createSlabEntry } from '../src/ui/slabentry.js';

const label = (patch = {}) => ({ company: null, grade: null, number: null, name: null, cert: null, ...patch });

const choose = (select, value) => {
  select.value = value;
  select.dispatchEvent(new Event('change'));
};

describe('createSlabEntry', () => {
  it('will not add a slab whose label had no grade or company until both are chosen', () => {
    const onAdd = vi.fn();
    const entry = createSlabEntry(label(), { onAdd });

    expect(entry.addBtn.disabled).toBe(true);
    expect(entry.addBtn.textContent).not.toContain('PSA');
    expect(entry.grade.value).toBe('');
    expect(entry.company.value).toBe('');

    choose(entry.company, 'CGC');
    expect(entry.addBtn.disabled).toBe(true);

    choose(entry.grade, '9');
    expect(entry.addBtn.disabled).toBe(false);
    expect(entry.addBtn.textContent).toContain('Add CGC 9');

    entry.addBtn.click();
    expect(onAdd).toHaveBeenCalledWith({ company: 'CGC', grade: 9 });
  });

  it('still requires an explicit company when only the grade was read', () => {
    const onAdd = vi.fn();
    const entry = createSlabEntry(label({ company: null, grade: 9 }), { onAdd });

    expect(entry.addBtn.disabled).toBe(true);
    expect(entry.grade.value).toBe('9');
    choose(entry.company, 'PSA');
    expect(entry.addBtn.disabled).toBe(false);
    entry.addBtn.click();
    expect(onAdd).toHaveBeenCalledWith({ company: 'PSA', grade: 9 });
  });

  it('preselects a fully read label and never changes the grade', () => {
    const onAdd = vi.fn();
    const entry = createSlabEntry(label({ company: 'PSA', grade: 8 }), { onAdd });

    expect(entry.addBtn.disabled).toBe(false);
    expect(entry.grade.value).toBe('8');
    expect(entry.company.value).toBe('PSA');
    entry.addBtn.click();
    expect(onAdd).toHaveBeenCalledWith({ company: 'PSA', grade: 8 });
  });
});
