export interface RemoteControlSessionState {
  clientId: string;
  sessionId: string;
  sessionEpoch: number;
  active: boolean;
  openedAt: number;
  ready: boolean;
  unsupportedPermanently: boolean;
  disabledReason?: string;
  lastSeq: number;
}

export class RemoteControlSessionManager {
  private currentSession: RemoteControlSessionState | null = null;
  private epochCounter = 100;

  /**
   * Mở hoặc chuyển phiên điều khiển 1-1 rc.
   * Nếu có phiên cũ khác clientId hoặc sessionId, đóng phiên cũ và tăng epoch.
   */
  openSession(clientId: string, sessionId: string = 'default'): { sessionEpoch: number; isNew: boolean } {
    const cleanClient = clientId.trim().toLowerCase();
    const cleanSession = sessionId.trim() || 'default';

    if (
      this.currentSession &&
      this.currentSession.active &&
      this.currentSession.clientId === cleanClient &&
      this.currentSession.sessionId === cleanSession
    ) {
      return { sessionEpoch: this.currentSession.sessionEpoch, isNew: false };
    }

    // Đóng phiên cũ nếu tồn tại
    if (this.currentSession && this.currentSession.active) {
      this.currentSession.active = false;
      this.currentSession.ready = false;
    }

    this.epochCounter += 1;
    const nextEpoch = this.epochCounter;
    this.currentSession = {
      clientId: cleanClient,
      sessionId: cleanSession,
      sessionEpoch: nextEpoch,
      active: true,
      openedAt: Date.now(),
      ready: false,
      unsupportedPermanently: false,
      disabledReason: undefined,
      lastSeq: 0,
    };
    return { sessionEpoch: nextEpoch, isNew: true };
  }

  getCurrentSession(): RemoteControlSessionState | null {
    return this.currentSession;
  }

  setReady(clientId: string, epoch: number, ready: boolean): boolean {
    if (
      this.currentSession &&
      this.currentSession.active &&
      this.currentSession.sessionEpoch === epoch &&
      this.currentSession.clientId === clientId.trim().toLowerCase() &&
      !this.currentSession.unsupportedPermanently
    ) {
      this.currentSession.ready = ready;
      return true;
    }
    return false;
  }

  setUnsupportedPermanently(clientId: string, epoch: number, reason?: string): void {
    if (
      this.currentSession &&
      this.currentSession.sessionEpoch === epoch &&
      this.currentSession.clientId === clientId.trim().toLowerCase()
    ) {
      this.currentSession.unsupportedPermanently = true;
      this.currentSession.disabledReason = reason || 'UNSUPPORTED_COMMAND';
      this.currentSession.ready = false;
      this.currentSession.active = false;
    }
  }

  /**
   * Cấp phát số seq tăng dần nghiêm ngặt trong phạm vi phiên rc hiện tại.
   * Ngăn gửi seq trễ/trùng khiến máy con drop gói chuột/phím.
   */
  nextSeq(clientId: string, epoch: number, preferredSeq?: number): number | null {
    if (
      !this.currentSession ||
      !this.currentSession.active ||
      this.currentSession.sessionEpoch !== epoch ||
      this.currentSession.clientId !== clientId.trim().toLowerCase()
    ) {
      return null;
    }
    const candidate =
      typeof preferredSeq === 'number' && Number.isFinite(preferredSeq) && preferredSeq > this.currentSession.lastSeq
        ? Math.floor(preferredSeq)
        : this.currentSession.lastSeq + 1;
    this.currentSession.lastSeq = candidate;
    return candidate;
  }

  isReady(clientId: string, epoch: number): boolean {
    if (
      this.currentSession &&
      this.currentSession.active &&
      this.currentSession.sessionEpoch === epoch &&
      this.currentSession.clientId === clientId.trim().toLowerCase()
    ) {
      return this.currentSession.ready && !this.currentSession.unsupportedPermanently;
    }
    return false;
  }

  isPermanentlyUnsupported(clientId: string): boolean {
    return (
      Boolean(this.currentSession) &&
      this.currentSession!.clientId === clientId.trim().toLowerCase() &&
      this.currentSession!.unsupportedPermanently
    );
  }

  getDisabledReason(clientId: string): string | undefined {
    if (
      this.currentSession &&
      this.currentSession.clientId === clientId.trim().toLowerCase() &&
      this.currentSession.unsupportedPermanently
    ) {
      return this.currentSession.disabledReason;
    }
    return undefined;
  }

  closeSession(): { clientId: string; sessionEpoch: number } | null {
    if (!this.currentSession || !this.currentSession.active) return null;
    const closed = this.currentSession;
    this.currentSession.active = false;
    this.currentSession.ready = false;
    return { clientId: closed.clientId, sessionEpoch: closed.sessionEpoch };
  }
}

export const remoteControlSessionManager = new RemoteControlSessionManager();
