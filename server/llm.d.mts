import type { IncomingMessage, ServerResponse } from 'node:http';

export function normalizeEndpoint(baseUrl: string): string;
export function extractText(data: unknown, raw?: string): string;
export function forwardLlm(
  payload: unknown,
): Promise<{ status: number; data: Record<string, unknown> }>;
export function handleLlmHttp(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void>;
