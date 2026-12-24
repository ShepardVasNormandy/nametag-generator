// Vite replaces the literal import.meta.glob call, so testing for the function itself would fail in the browser.
export const localUrls: Record<string, string> = 'Bun' in globalThis
  ? {}
  : import.meta.glob<string>('/fonts/*.{ttf,otf}', { query: '?url', import: 'default', eager: true });
