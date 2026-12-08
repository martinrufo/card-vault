import { h } from './dom.js';

export const COMPANIES = ['PSA', 'CGC', 'BGS', 'SGC', 'TAG'];
export const GRADES = [10, 9.5, 9, 8.5, 8, 7.5, 7, 6.5, 6, 5.5, 5, 4.5, 4, 3.5, 3, 2.5, 2, 1.5, 1];

function chipSelect(labelText, options, value, placeholder) {
  const select = h('select', { class: 'chip-select', 'aria-label': labelText });
  if (value == null) select.append(h('option', { value: '', selected: true }, placeholder));
  for (const o of options) select.append(h('option', { value: String(o), selected: o === value }, String(o)));
  return select;
}

/**
 * Company + grade controls for a slab. An unread label starts with placeholders and a disabled Add,
 * so adding one always records a grade the owner picked, never a guessed PSA 10.
 */
export function createSlabEntry(label, { onChange = () => {}, onAdd = () => {} } = {}) {
  const company = chipSelect('Grading company', COMPANIES, label.company ?? null, '— pick a company');
  const grade = chipSelect('Grade', GRADES, label.grade ?? null, '— pick a grade');
  const addBtn = h('button', { class: 'btn primary', type: 'button', disabled: true });
  const values = () => ({ company: company.value, grade: Number(grade.value) });
  const valid = () => company.value !== '' && grade.value !== '';

  function paint() {
    addBtn.disabled = !valid();
    const v = values();
    addBtn.textContent = !company.value ? 'Pick a company' : !grade.value ? 'Pick a grade' : `Add ${v.company} ${v.grade}`;
  }
  function changed() {
    paint();
    onChange(values(), valid());
  }

  company.addEventListener('change', changed);
  grade.addEventListener('change', changed);
  addBtn.addEventListener('click', () => {
    if (valid()) onAdd(values());
  });
  paint();
  return { company, grade, addBtn, values, valid };
}
