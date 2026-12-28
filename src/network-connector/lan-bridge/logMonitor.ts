export type LanLogLevel = 'info' | 'warn' | 'error';
export type LanLogDirection = 'in' | 'out' | 'sys' | 'alert';

export interface LanBridgeLogEntry {
  id: string;
  timestamp: string;
  level: LanLogLevel;
  direction: LanLogDirection;
  clientId?: string;
  machineName?: string;
  ipAddress?: string;
  type: string;
  summary: string;
}

export interface LanBridgeCounters {
  packetsIn: number;
  packetsOut: number;
  droppedPackets: number;
  alertsCount: number;
  startedAt: string;
}

export class LanBridgeLogMonitor {
  private readonly maxEntries: number;
  private logs: LanBridgeLogEntry[] = [];
  private readonly counters: LanBridgeCounters = {
    packetsIn: 0,
    packetsOut: 0,
    droppedPackets: 0,
    alertsCount: 0,
    startedAt: new Date().toISOString(),
  };
  private readonly listeners = new Set<() => void>();

  constructor(maxEntries = 200) {
    this.maxEntries = Math.max(20, maxEntries);
  }

  record(entry: Omit<LanBridgeLogEntry, 'id' | 'timestamp'> & { timestamp?: string }): LanBridgeLogEntry {
    const fullEntry: LanBridgeLogEntry = {
      id: `lblog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: entry.timestamp ?? new Date().toISOString(),
      level: entry.level,
      direction: entry.direction,
      clientId: entry.clientId,
      machineName: entry.machineName,
      ipAddress: entry.ipAddress,
      type: entry.type,
      summary: entry.summary,
    };

    if (entry.direction === 'in') {
      this.counters.packetsIn += 1;
    } else if (entry.direction === 'out') {
      this.counters.packetsOut += 1;
    } else if (entry.direction === 'alert') {
      this.counters.alertsCount += 1;
    }

    this.logs = [fullEntry, ...this.logs].slice(0, this.maxEntries);
    for (const listener of this.listeners) {
      listener();
    }
    return fullEntry;
  }

  recordDropped(params: {
    ipAddress?: string;
    clientId?: string;
    errorCode: string;
    reason: string;
  }): LanBridgeLogEntry {
    this.counters.droppedPackets += 1;
    return this.record({
      level: 'warn',
      direction: 'sys',
      ipAddress: params.ipAddress,
      clientId: params.clientId,
      type: `dropped:${params.errorCode}`,
      summary: params.reason,
    });
  }

  getCounters(): LanBridgeCounters {
    return { ...this.counters };
  }

  getLogs(limit = 100): LanBridgeLogEntry[] {
    return this.logs.slice(0, Math.max(1, limit));
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
