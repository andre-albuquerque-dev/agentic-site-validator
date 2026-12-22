/** Whether a Node.js version meets a `>=major.minor` range, the only form package.json uses. */
export function satisfies(version, range) {
  const [major, minor] = version.split('.').map(Number);
  const [minMajor, minMinor = 0] = range.replace('>=', '').split('.').map(Number);
  return major > minMajor || (major === minMajor && minor >= minMinor);
}
