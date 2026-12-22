/**
 * The product's logo: a browser window and the tick that approves it, drawn
 * past the window's corner. The window takes the ink that shows on its
 * background. `public/logo.svg` and `public/favicon.svg` draw the same shapes.
 */
export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 100 100" aria-hidden="true">
      <path
        className="logo-window"
        d="M20 17H71A14 14 0 0 1 85 31V77A14 14 0 0 1 71 91H20A14 14 0 0 1 6 77V31A14 14 0 0 1 20 17Z"
      />
      <g className="logo-gap">
        <circle cx="21" cy="30" r="4" />
        <circle cx="34" cy="30" r="4" />
        <circle cx="47" cy="30" r="4" />
        <path d="M27 58L45 76L90 22" />
      </g>
      <path className="logo-tick" d="M27 58L45 76L90 22" />
    </svg>
  );
}
