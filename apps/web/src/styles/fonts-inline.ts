/** The fonts as data, for the exported report, which loads nothing. The Latin files cover both of the app's languages. */
import mono from '@fontsource-variable/atkinson-hyperlegible-mono/files/atkinson-hyperlegible-mono-latin-wght-normal.woff2?inline';
import next from '@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2?inline';

const face = (family: string, data: string) =>
  `@font-face{font-family:'${family}';font-style:normal;font-weight:200 800;src:url(${data}) format('woff2')}`;

export const FONT_FACES = [
  face('Atkinson Hyperlegible Next Variable', next),
  face('Atkinson Hyperlegible Mono Variable', mono),
].join('\n');
