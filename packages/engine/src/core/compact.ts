/**
 * Optional fields must be absent, not `undefined` (`exactOptionalPropertyTypes`).
 * `compact` drops undefined properties, so an object with optional fields can be
 * written in one literal instead of one conditional spread per field.
 */
type Compact<T> = { [K in keyof T as undefined extends T[K] ? never : K]: T[K] } & {
  [K in keyof T as undefined extends T[K] ? K : never]?: Exclude<T[K], undefined>;
};

export function compact<T extends object>(value: T): Compact<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Compact<T>;
}
