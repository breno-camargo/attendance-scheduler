const contractPalette = [
  '#67d9ec',
  '#54268c',
  '#008c3f',
  '#f38bbd',
  '#204db2',
  '#ffad85',
  '#918b82',
  '#ac4de1',
  '#113148',
  '#85ddaa',
  '#aa2870',
  '#9bc3ff',
  '#805135',
  '#c5a7f2',
  '#20656f',
  '#7382a4',
];

export const fallbackVisitColor = '#008c3f';

export function contractTextColor(background: string): string {
  if (!background.startsWith('#')) return '#fff';

  const rgb = [1, 3, 5].map((index) => {
    const channel = parseInt(background.slice(index, index + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  return luminance > 0.179 ? '#000' : '#fff';
}

export function contractColorMap(contractIds: Iterable<string>): ReadonlyMap<string, string> {
  return new Map(
    [...new Set(contractIds)].sort().map((id, index) => {
      const hue = 150 + ((index * 137.508) % 185);
      return [id, contractPalette[index] ?? `hsl(${hue.toFixed(3)} 62% 31%)`];
    }),
  );
}
