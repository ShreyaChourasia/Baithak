/** One line per family at a table, each person named once.
 *  "Bhanwar Lal Jain family" with Bhanwar Lal Jain and Sushila Jain -> "Bhanwar Lal Jain, Sushila".
 *  If the head isn't at this table, the family is named after the people: "Saanvi, Anita · Harsh Jain family". */
export function familyLine(household: string, names: string[]): string {
  const head = household.replace(/ family( \(\d+\))?$/, '')
  const surname = head.split(' ').at(-1) ?? ''
  const given = (n: string) => (surname && n.endsWith(` ${surname}`) ? n.slice(0, -surname.length - 1) : n)
  if (names.includes(head)) return [head, ...names.filter(n => n !== head).map(given)].join(', ')
  return `${names.map(given).join(', ')} · ${household}`
}
