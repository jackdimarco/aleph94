export type MatchMediaFn = (query: string) => { readonly matches: boolean };

export function isTouchOnlyDevice(
  matchMediaFn: MatchMediaFn | undefined = typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function'
    ? (query: string) => window.matchMedia(query)
    : undefined,
): boolean {
  if (!matchMediaFn) {
    return false;
  }
  const hasCoarsePrimary = matchMediaFn('(pointer: coarse)').matches;
  const hasAnyFinePointer = matchMediaFn('(any-pointer: fine)').matches;
  return hasCoarsePrimary && !hasAnyFinePointer;
}
