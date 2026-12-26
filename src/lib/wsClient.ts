import { getSessionToken } from './apiClient.ts';

export type WsEvent =
  | { type: 'presence'; onlineUids: string[] }
  | { type: 'auth_ok'; uid: string; onlineUids: string[] }
  | { type: 'auth_error'; message?: string }
  | { type: 'db_change'; paths: string[]; collections: string[] }
  | { type: 'typing'; roomType: 'dm' | 'group'; roomId: string; uid: string; name: string; isTyping: boolean }
  | { type: 'message_ping'; roomType: 'dm' | 'group'; roomId: string; senderId: string; senderName: string; preview: string }
  | { type: 'location_ping'; uid: string; name: string; lat: number; lng: number; sharingEnabled: boolean };

type Listener = (ev: WsEvent) => void;

class TourMateSocketClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private active = false;
  private currentPhotoURL = '';
  private activeToken: string | null = null;
  private failedAttempts = 0;

  connect(photoURL?: string) {
    this.active = true;
    this.failedAttempts = 0;
    if (photoURL !== undefined) this.currentPhotoURL = photoURL;
    const token = getSessionToken();
    if (!token) return;
    if (this.ws && this.activeToken !== token) {
      this.ws.close();
      this.ws = null;
    }
    this.openSocket();
  }

  private openSocket() {
    const token = getSessionToken();
    if (!this.active || !token) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.activeToken = token;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.failedAttempts = 0;
        const latestToken = getSessionToken();
        if (latestToken && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'auth', token: latestToken, photoURL: this.currentPhotoURL }));
        }
      };

      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(String(event.data)) as WsEvent;
          this.listeners.forEach((cb) => cb(parsed));
        } catch {
          // Ignore malformed message
        }
      };

      ws.onclose = () => {
        this.ws = null;
        this.activeToken = null;
        if (this.active && getSessionToken() && this.failedAttempts < 3) {
          this.failedAttempts += 1;
          if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
          this.reconnectTimer = setTimeout(() => this.openSocket(), 3500 * this.failedAttempts);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    } catch {
      this.failedAttempts += 1;
    }
  }

  disconnect() {
    this.active = false;
    this.activeToken = null;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  send(payload: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const wsClient = new TourMateSocketClient();
