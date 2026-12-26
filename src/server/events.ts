import type { Response } from 'express';

export interface RealtimeEvent {
  type:
    | 'registration.created'
    | 'registration.updated'
    | 'member.created'
    | 'member.updated'
    | 'payment.created'
    | 'attendance.updated'
    | 'plan.updated'
    | 'settings.updated'
    | 'whatsapp.updated';
  payload: Record<string, unknown>;
  timestamp: string;
}

const clients = new Set<Response>();

export function registerSseClient(res: Response) {
  clients.add(res);
  res.on('close', () => {
    clients.delete(res);
  });
}

export function broadcastEvent(type: RealtimeEvent['type'], payload: Record<string, unknown>) {
  const event: RealtimeEvent = {
    type,
    payload,
    timestamp: new Date().toISOString(),
  };
  const message = `event: update\ndata: ${JSON.stringify(event)}\n\n`;
  for (const res of clients) {
    try {
      res.write(message);
    } catch {
      clients.delete(res);
    }
  }
}
