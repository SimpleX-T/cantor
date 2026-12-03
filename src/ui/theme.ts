/** Each part gets a stable colour so S/A/T/B read the same across grid, mixer and insights. */
const PART_VARS = ['var(--p0)', 'var(--p1)', 'var(--p2)', 'var(--p3)', 'var(--p4)', 'var(--p5)'];
export const partColor = (i: number) => PART_VARS[i % PART_VARS.length];
