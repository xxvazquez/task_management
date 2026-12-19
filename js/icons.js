// Every icon is in icons.svg, as lines ("sun") and as pixels ("px-sun").

let names;
/** The names of all pictures, for choosing one: { creatures, icons }. */
export function iconNames() {
  names ||= fetch('icons.svg').then((r) => r.text()).then((svg) => {
    const find = (pattern) => [...svg.matchAll(pattern)].map((m) => m[1]);
    return { creatures: find(/class="creature" id="(?!px-)([^"]+)"/g), icons: find(/<symbol id="(?!px-)([^"]+)"/g) };
  });
  return names;
}

// A fitting icon for a task that has none chosen. First match wins, so the more specific words come first
export const WORDS = [
  [/load .*dishwasher/, 'dishwasher-in'], [/empty .*dishwasher/, 'dishwasher-out'], [/dishwasher/, 'dishwasher'],
  [/washing machine|laundry/, 'washing-machine'], [/dryer/, 'dryer'], [/filter/, 'filter'],
  [/dark clothes/, 'shirt-dark'], [/clothes|shirt/, 'shirt'], [/mattress/, 'mattress'], [/pillow|cushion/, 'pillow'],
  [/duvet/, 'duvet'], [/\bbed\b|sheets/, 'bed'], [/sofa|living/, 'sofa'], [/chair/, 'chair'], [/desk/, 'desk'],
  [/towel/, 'towel'], [/cloths?\b/, 'cloth'], [/sponge/, 'sponge'], [/\bmat\b|rug/, 'mat'],
  [/hoover|vacuum/, 'hoover'], [/sweep|broom/, 'broom'], [/mop/, 'mop'], [/dust/, 'duster'],
  [/fridge|freezer/, 'fridge'], [/microwave/, 'microwave'], [/oven/, 'oven'], [/grill/, 'grill'],
  [/cupboard|wardrobe/, 'cupboard'], [/rubbish|\bbins?\b|recycling/, 'bin'], [/radiator/, 'radiator'],
  [/toilet/, 'toilet'], [/shower/, 'shower'], [/sink|washing up/, 'sink'], [/mirror/, 'mirror'],
  [/window/, 'window'], [/handle|door/, 'handle'], [/wipe|worktop|surface|clean/, 'spray'], [/tidy|shop/, 'basket'],
  [/plant|garden/, 'plant'], [/phone/, 'no-phone'], [/screen/, 'no-screen'], [/floss|teeth/, 'floss'],
  [/cream/, 'jar'], [/\bface\b/, 'basin'], [/vitamin|supplement|tablet|medicine/, 'pill'],
  [/walk|\brun\b/, 'walk'], [/stretch|yoga/, 'stretch'], [/gym|exercise/, 'dumbbell'],
  [/water|drink/, 'glass'], [/coffee|\btea\b/, 'coffee'], [/soup/, 'soup'], [/lunch|eat\b/, 'plate'],
  [/breakfast|dinner|meal|cook/, 'bowl'], [/read|study|book/, 'book'], [/sleep|night/, 'moon'],
  [/date|fun|love/, 'heart'], [/talk|call|chat/, 'chat'], [/^take /, 'pill'], [/^other$/, 'pencil'],
];

export function iconFor(task) {
  if (task.icon) return task.icon;
  const text = task.text.toLowerCase();
  return WORDS.find(([words]) => words.test(text))?.[1] || '';
}
