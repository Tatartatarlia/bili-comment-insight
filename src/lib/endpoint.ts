const rawBase = import.meta.env.VITE_API_BASE || '';

export const apiBase = rawBase.replace(/\/$/, '');
export const crossOriginApi = Boolean(apiBase);
export const serverAiMode = import.meta.env.VITE_AI_MODE === 'server';
export const fetchCredentials: RequestCredentials = crossOriginApi ? 'omit' : 'include';

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${apiBase}${normalized}`;
}
