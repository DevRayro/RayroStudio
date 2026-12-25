// Original display lettering for the six-digit hexadecimal outfit codes.
// Coordinates use an 80-unit cap height, with a small overshoot on round letters.
// The extra letters cover the default title. Other text uses the bundled typeface.
const glyphs: Record<string, [number, string]> = {
  '0': [
    68,
    'M34 -1C12 -1 0 16 0 40S12 81 34 81S68 64 68 40S56 -1 34 -1Z M34 20C42 20 46 28 46 40S42 60 34 60S22 52 22 40S26 20 34 20Z',
  ],
  '1': [30, 'M0 6L23 -1H30V80H8V24L0 26Z'],
  '2': [
    65,
    'M1 73C22 56 43 40 43 30C43 18 25 14 21 32L2 26C4 10 17 -1 33 -1C50 -1 64 10 64 28C64 40 54 51 41 60H65V80H1Z',
  ],
  '3': [
    59,
    'M3 19C6 6 16 -2 31 -2C54 -2 63 22 46 34C68 44 61 81 30 81C14 81 3 73 0 59L19 54C22 64 37 64 37 54C37 46 29 42 19 42L22 32C30 32 34 29 34 23C34 16 24 15 22 23Z',
  ],
  '4': [72, 'M0 63L27 0H50L29 47H43V29H64V47H72V66H64V80H43V66H0Z'],
  '5': [
    62,
    'M9 0H54V20H25L24 27C42 20 62 30 62 51C62 69 48 81 30 81C17 81 5 74 0 63L18 55C23 64 39 64 39 52C39 41 24 40 14 48L4 43Z',
  ],
  '6': [
    61,
    'M26 0H51L34 29C50 28 61 38 61 54C61 70 48 81 30 81S0 68 0 52C0 42 8 30 26 0Z M30 45A9 9 0 1 0 30 63A9 9 0 1 0 30 45Z',
  ],
  '7': [60, 'M0 0H60V3L30 80H6L30 20H0Z'],
  '8': [
    62,
    'M14 35C-4 23 7 -1 31 -1S66 23 48 35C70 47 64 81 31 81S-8 47 14 35Z M31 16A6.5 6.5 0 1 0 31 29A6.5 6.5 0 1 0 31 16Z M31 44A9.5 9.5 0 1 0 31 63A9.5 9.5 0 1 0 31 44Z',
  ],
  '9': [
    61,
    'M35 80H10L27 51C11 52 0 42 0 26C0 10 13 -1 31 -1S61 12 61 28C61 38 53 50 35 80Z M31 17A9 9 0 1 0 31 35A9 9 0 1 0 31 17Z',
  ],
  A: [84, 'M0 80L37 -1H47L84 80H61L57 71H27L23 80Z M34 55H50L42 37Z'],
  B: [
    61,
    'M0 0H28C50 0 60 21 46 35C70 39 65 80 37 80H0Z M21 19V31H26C35 31 35 19 25 19Z M21 46V60H31C43 60 43 46 30 46Z',
  ],
  C: [75, 'M74 10L62 26C42 11 22 23 22 40C22 58 43 68 62 53L75 70C43 96 0 75 0 40C0 4 43 -14 74 10Z'],
  D: [71, 'M0 0H26C54 0 71 16 71 40C71 64 54 80 26 80H0Z M21 20V60H27C56 60 56 20 27 20Z'],
  E: [52, 'M0 0H52V20H21V31H46V49H21V60H52V80H0Z'],
  F: [52, 'M0 0H52V20H21V32H46V51H21V80H0Z'],
  I: [21, 'M0 0H21V80H0Z'],
  O: [
    88,
    'M44 -2C19 -2 0 16 0 40S19 82 44 82S88 64 88 40S69 -2 44 -2Z M44 19C57 19 66 28 66 40S57 61 44 61S22 52 22 40S31 19 44 19Z',
  ],
  S: [
    60,
    'M57 12L44 25C37 17 24 16 24 23C24 32 60 33 60 55C60 85 17 91 0 67L14 53C23 65 38 65 38 57C38 48 2 47 2 23C2 -3 40 -12 57 12Z',
  ],
  T: [60, 'M0 0H60V20H41V80H19V20H0Z'],
  U: [68, 'M0 0H22V49C22 66 46 66 46 49V0H68V50C68 69 53 82 34 82S0 69 0 50Z'],
}
const shapes = new Map<string, Path2D>()
export function letters(text: string) {
  if (!text || text.length > 64 || ![...text].every((c) => Object.hasOwn(glyphs, c))) return
  const path = new Path2D()
  let width = 0
  for (const [i, c] of [...text].entries()) {
    const [advance, svg] = glyphs[c]
    if (i > 0) width += 8.5 - (/[A17]/.test(c) ? 2 : 0) - (/[A7]/.test(text[i - 1]) ? 2 : 0)
    if (!shapes.has(c)) shapes.set(c, new Path2D(svg))
    path.addPath(shapes.get(c)!, { e: width })
    width += advance
  }
  return { path, width }
}
