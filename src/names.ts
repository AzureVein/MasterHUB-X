/** Adds a number when the name is already taken. */
export function freeName(base: string, taken: string[]): string {
  let name = base;
  for (let index = 2; taken.includes(name); index += 1) name = `${base} ${index}`;
  return name;
}
