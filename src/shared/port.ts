export const DEFAULT_PORT = 5377;

/** MOVIES_AND_BOOKS_PORT is for trying things out without touching my list. */
export function readPort(env: Record<string, string | undefined>): number {
  return Number(env.MOVIES_AND_BOOKS_PORT ?? DEFAULT_PORT);
}
