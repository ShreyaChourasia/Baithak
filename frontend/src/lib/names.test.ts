import { expect, test } from 'vitest'
import { familyLine } from './names'

test('the head of the family is named once, with everyone else by given name', () => {
  expect(familyLine('Anil Goyal family', ['Anil Goyal', 'Sunita Goyal'])).toBe('Anil Goyal, Sunita')
  expect(familyLine('Kamla Devi Sharma family', ['Kamla Devi Sharma'])).toBe('Kamla Devi Sharma')
})

test('no name appears twice', () => {
  const line = familyLine('Pradeep Gupta family (2)', ['Pradeep Gupta', 'Riya Gupta', 'Arav Gupta'])
  expect(line).toBe('Pradeep Gupta, Riya, Arav')
  expect(line.split(', ').length).toBe(new Set(line.split(', ')).size)
})

test('a family split across tables is labelled by its household', () => {
  expect(familyLine('Harsh Jain family', ['Saanvi Jain', 'Anita Mehta'])).toBe('Saanvi, Anita Mehta · Harsh Jain family')
})
