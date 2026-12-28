/// <reference types="node" />
import dgram from 'node:dgram';
import os from 'node:os';

export interface LanBeaconPayload {
  service: 'phongtinhoc';
  serverName: string;
  roomName: string;
  roomCode: string;
  wsPort: number;
  ip: string;
  /** Giữ tương thích ngược cho các bản StudentAgent đọc host/port/path */
  host: string;
  port: number;
  path: string;
}

export interface LanInterfaceCandidate {
  name: string;
  address: string;
  netmask: string;
  broadcast: string;
  priority: number;
}

export interface UdpLanBeaconOptions {
  wsPort?: number;
  wsPath?: string;
  udpPort?: number;
  serverName?: string;
  roomName?: string;
  roomCode?: string;
  intervalMs?: number;
  advertiseHost?: string;
  logToConsole?: boolean;
}

export interface UdpLanBeaconStatus {
  active: boolean;
  service: 'phongtinhoc';
  serverName: string;
  roomName: string;
  roomCode: string;
  ip: string;
  host: string;
  wsPort: number;
  wsPath: string;
  udpPort: number;
  intervalMs: number;
  broadcastTargets: string[];
  candidates: LanInterfaceCandidate[];
  packetsSent: number;
  lastSentAt: string | null;
}

const VIRTUAL_ADAPTER_REGEX =
  /vmware|virtualbox|vbox|vethernet|hyper-v|wsl|docker|virbr|br-|tun|tap|zerotier|hamachi|tailscale|bluetooth|loopback|npcap|km-test|pseudo|isatap|teredo/i;

export function isApipaAddress(ip: string): boolean {
  return ip.startsWith('169.254.');
}

export function isLoopbackAddress(ip: string): boolean {
  return ip.startsWith('127.');
}

export function isPrivateLanIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 192 && b === 168) return true;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

function ipv4ToUint32(ip: string): number {
  const parts = ip.split('.').map((n) => Number(n) & 255);
  return (((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0);
}

function uint32ToIpv4(val: number): string {
  return [
    (val >>> 24) & 255,
    (val >>> 16) & 255,
    (val >>> 8) & 255,
    val & 255,
  ].join('.');
}

export function computeSubnetBroadcast(ip: string, netmask: string): string {
  try {
    const ipNum = ipv4ToUint32(ip);
    const maskNum = ipv4ToUint32(netmask);
    const broadcastNum = (ipNum | (~maskNum >>> 0)) >>> 0;
    return uint32ToIpv4(broadcastNum);
  } catch {
    return '255.255.255.255';
  }
}

/**
 * Lọc danh sách card mạng IPv4 thực để phát UDP Beacon.
 * Tự động loại bỏ loopback, APIPA (`169.254.x.x`), IPv6 và các card ảo (VMware, WSL, Hyper-V, VirtualBox...).
 */
export function discoverLanIpv4Candidates(): LanInterfaceCandidate[] {
  const nets = os.networkInterfaces();
  const candidates: LanInterfaceCandidate[] = [];

  for (const [name, addrs] of Object.entries(nets)) {
    if (!addrs) continue;
    if (VIRTUAL_ADAPTER_REGEX.test(name)) continue;

    for (const addr of addrs) {
      if (addr.internal) continue;
      if (addr.family !== 'IPv4') continue;
      if (isLoopbackAddress(addr.address)) continue;
      if (isApipaAddress(addr.address)) continue;

      const isPrivate = isPrivateLanIpv4(addr.address);
      const isEthernetHint = /eth|enp|eno|ethernet|lan/i.test(name);
      const isWifiHint = /wi-?fi|wlan|wlp/i.test(name);

      let priority = 10;
      if (isPrivate) priority += 50;
      if (isEthernetHint) priority += 20;
      else if (isWifiHint) priority += 10;

      candidates.push({
        name,
        address: addr.address,
        netmask: addr.netmask,
        broadcast: computeSubnetBroadcast(addr.address, addr.netmask),
        priority,
      });
    }
  }

  return candidates.sort((a, b) => b.priority - a.priority);
}

/**
 * Bộ phát UDP LAN Beacon định kỳ trên cổng UDP 8766 (qua tất cả card mạng LAN/Wi-Fi đang hoạt động)
 * để máy con tự dò tìm máy chủ theo tên phòng và cổng mà không cần nhập IP thủ công.
 */
export class UdpLanBeacon {
  private readonly wsPort: number;
  private readonly wsPath: string;
  private readonly udpPort: number;
  private serverName: string;
  private roomName: string;
  private roomCode: string;
  private readonly intervalMs: number;
  private readonly advertiseHostOverride?: string;
  private readonly logToConsole: boolean;

  private socket: dgram.Socket | null = null;
  private readonly adapterSockets = new Map<string, dgram.Socket>();
  private readonly adapterBindFailed = new Set<string>();
  private syncingAdapters = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private active = false;
  private packetsSent = 0;
  private lastSentAt: string | null = null;
  private currentHost = '127.0.0.1';
  private broadcastTargets: string[] = [];
  private candidates: LanInterfaceCandidate[] = [];

  constructor(options?: UdpLanBeaconOptions) {
    this.wsPort = options?.wsPort ?? 8765;
    const rawPath = options?.wsPath ?? '/ws';
    this.wsPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
    this.udpPort = options?.udpPort ?? 8766;
    const initialServer = options?.serverName?.trim();
    const initialRoom = options?.roomName?.trim();
    this.serverName = initialServer || 'phongtinhoc';
    this.roomName = initialRoom || this.serverName || 'phongtinhoc';
    this.roomCode = options?.roomCode?.trim() || 'PTH01';
    this.intervalMs = Math.max(1000, options?.intervalMs ?? 2000);
    const override = options?.advertiseHost?.trim();
    this.advertiseHostOverride =
      override && !isApipaAddress(override) && !isLoopbackAddress(override)
        ? override
        : undefined;
    this.logToConsole = options?.logToConsole ?? true;
    this.refreshNetworkCandidates();
  }

  updateConfig(patch: {
    serverName?: string;
    roomName?: string;
    roomCode?: string;
  }): UdpLanBeaconStatus {
    if (typeof patch.serverName === 'string' && patch.serverName.trim()) {
      this.serverName = patch.serverName.trim();
    }
    if (typeof patch.roomName === 'string' && patch.roomName.trim()) {
      this.roomName = patch.roomName.trim();
    }
    if (typeof patch.roomCode === 'string' && patch.roomCode.trim()) {
      this.roomCode = patch.roomCode.trim();
    }
    if (this.logToConsole) {
      console.info(
        `[LAN-Beacon] Cập nhật thông tin phòng quảng bá: serverName="${this.serverName}", roomName="${this.roomName}", roomCode="${this.roomCode}"`
      );
    }
    return this.getStatus();
  }

  private refreshNetworkCandidates(): boolean {
    const previousHost = this.currentHost;
    const previousAddrs = this.candidates.map((c) => c.address).join(',');
    this.candidates = discoverLanIpv4Candidates();
    if (this.advertiseHostOverride) {
      this.currentHost = this.advertiseHostOverride;
    } else if (this.candidates.length > 0) {
      this.currentHost = this.candidates[0].address;
    } else {
      this.currentHost = '127.0.0.1';
    }

    const targets = new Set<string>();
    for (const c of this.candidates) {
      if (c.broadcast && !isApipaAddress(c.broadcast)) {
        targets.add(c.broadcast);
      }
    }
    targets.add('255.255.255.255');
    this.broadcastTargets = Array.from(targets);

    const nextAddrs = this.candidates.map((c) => c.address).join(',');
    const changed = previousHost !== this.currentHost || previousAddrs !== nextAddrs;
    if (changed) {
      this.adapterBindFailed.clear();
      if (this.active && previousHost !== this.currentHost && this.logToConsole) {
        console.info(
          `[LAN-Beacon] Phát hiện thay đổi IPv4 LAN máy chủ: ${previousHost} → ${this.currentHost} (targets=[${this.broadcastTargets.join(', ')}])`
        );
      }
    }
    return changed;
  }

  private async syncAdapterSockets(): Promise<void> {
    if (!this.active || this.syncingAdapters) return;
    this.syncingAdapters = true;
    try {
      const activeAddrs = new Set(this.candidates.map((c) => c.address));

      for (const [addr, sock] of this.adapterSockets.entries()) {
        if (!activeAddrs.has(addr)) {
          this.adapterSockets.delete(addr);
          try {
            sock.close();
          } catch {
            // Bỏ qua
          }
        }
      }

      for (const candidate of this.candidates) {
        if (!this.active) break;
        if (
          this.adapterSockets.has(candidate.address) ||
          this.adapterBindFailed.has(candidate.address)
        ) {
          continue;
        }
        const nicSock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
        try {
          await new Promise<void>((resolve, reject) => {
            const onError = (err: Error) => {
              nicSock.removeListener('listening', onListening);
              reject(err);
            };
            const onListening = () => {
              nicSock.removeListener('error', onError);
              try {
                nicSock.setBroadcast(true);
              } catch {
                // Bỏ qua nếu môi trường không hỗ trợ setBroadcast
              }
              resolve();
            };
            nicSock.once('error', onError);
            nicSock.once('listening', onListening);
            nicSock.bind(0, candidate.address);
          });
          nicSock.on('error', () => {
            // Fallback sang socket 0.0.0.0 nếu NIC đổi IP đột ngột trước chu kỳ quét kế tiếp
            if (this.adapterSockets.get(candidate.address) === nicSock) {
              this.adapterSockets.delete(candidate.address);
            }
          });
          if (this.active) {
            this.adapterSockets.set(candidate.address, nicSock);
          } else {
            try {
              nicSock.close();
            } catch {
              // Bỏ qua
            }
          }
        } catch {
          this.adapterBindFailed.add(candidate.address);
          try {
            nicSock.close();
          } catch {
            // Bỏ qua
          }
        }
      }
    } finally {
      this.syncingAdapters = false;
    }
  }

  buildPayload(ipOverride?: string): LanBeaconPayload {
    const advertisedIp = ipOverride?.trim() || this.currentHost;
    return {
      service: 'phongtinhoc',
      serverName: this.serverName,
      roomName: this.roomName,
      roomCode: this.roomCode,
      wsPort: this.wsPort,
      ip: advertisedIp,
      host: advertisedIp,
      port: this.wsPort,
      path: this.wsPath,
    };
  }

  async start(): Promise<void> {
    if (this.active) return;
    this.refreshNetworkCandidates();

    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });

    await new Promise<void>((resolve, reject) => {
      const onError = (err: Error) => {
        socket.removeListener('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        socket.removeListener('error', onError);
        try {
          socket.setBroadcast(true);
        } catch {
          // Một số môi trường container không cho setBroadcast, vẫn không làm sập server
        }
        resolve();
      };
      socket.once('error', onError);
      socket.once('listening', onListening);
      socket.bind(0, '0.0.0.0');
    });

    socket.on('error', (err) => {
      if (this.logToConsole) {
        console.warn(`[LAN-Beacon] Lỗi UDP socket: ${err.message}`);
      }
    });

    this.socket = socket;
    this.active = true;

    await this.syncAdapterSockets();
    this.sendOnce();
    this.timer = setInterval(() => {
      const networkChanged = this.refreshNetworkCandidates();
      if (networkChanged) {
        void this.syncAdapterSockets();
      }
      this.sendOnce();
    }, this.intervalMs);

    if (this.logToConsole) {
      const adapterSummary =
        this.candidates.length > 0
          ? this.candidates.map((c) => `${c.name}:${c.address}`).join(', ')
          : 'none';
      console.info(
        `[LAN-Beacon] Đang phát UDP ${this.udpPort} mỗi ${this.intervalMs}ms → serverName="${this.serverName}", roomName="${this.roomName}", roomCode="${this.roomCode}", wsPort=${this.wsPort}, ip=${this.currentHost}, adapters=[${adapterSummary}], targets=[${this.broadcastTargets.join(', ')}]`
      );
    }
  }

  private sendBufferToTarget(sock: dgram.Socket, buf: Buffer, target: string): void {
    sock.send(buf, 0, buf.length, this.udpPort, target, (err) => {
      if (err && this.logToConsole && this.packetsSent === 0) {
        console.warn(`[LAN-Beacon] Không gửi được tới ${target}:${this.udpPort} (${err.message})`);
      }
    });
  }

  private sendOnce(): void {
    if (!this.socket || !this.active) return;
    if (this.candidates.length === 0 && !this.advertiseHostOverride) {
      // Không phát địa chỉ loopback/APIPA ra mạng LAN nếu chưa có IP thật
      return;
    }

    if (this.candidates.length > 0) {
      const dispatchedTargetsByFallback = new Set<string>();
      for (const candidate of this.candidates) {
        const effectiveIp = this.advertiseHostOverride ?? candidate.address;
        const payload = this.buildPayload(effectiveIp);
        const buf = Buffer.from(JSON.stringify(payload), 'utf8');
        const nicSock = this.adapterSockets.get(candidate.address);
        const perNicTargets = new Set<string>();
        if (candidate.broadcast && !isApipaAddress(candidate.broadcast)) {
          perNicTargets.add(candidate.broadcast);
        }
        perNicTargets.add('255.255.255.255');

        if (nicSock) {
          for (const target of perNicTargets) {
            this.sendBufferToTarget(nicSock, buf, target);
          }
        } else {
          for (const target of perNicTargets) {
            const dedupeKey = `${effectiveIp}::${target}`;
            if (dispatchedTargetsByFallback.has(dedupeKey)) continue;
            dispatchedTargetsByFallback.add(dedupeKey);
            this.sendBufferToTarget(this.socket, buf, target);
          }
        }
      }
    } else {
      const payload = this.buildPayload(this.advertiseHostOverride);
      const buf = Buffer.from(JSON.stringify(payload), 'utf8');
      for (const target of this.broadcastTargets) {
        this.sendBufferToTarget(this.socket, buf, target);
      }
    }

    this.packetsSent += 1;
    this.lastSentAt = new Date().toISOString();
  }

  async stop(): Promise<void> {
    if (!this.active && !this.socket && this.adapterSockets.size === 0) return;
    this.active = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    const socketsToClose: dgram.Socket[] = [];
    if (this.socket) {
      socketsToClose.push(this.socket);
      this.socket = null;
    }
    for (const sock of this.adapterSockets.values()) {
      socketsToClose.push(sock);
    }
    this.adapterSockets.clear();

    await Promise.all(
      socketsToClose.map(
        (sock) =>
          new Promise<void>((resolve) => {
            try {
              sock.close(() => resolve());
            } catch {
              resolve();
            }
          })
      )
    );
    if (this.logToConsole) {
      console.info('[LAN-Beacon] Đã dừng phát UDP LAN Beacon.');
    }
  }

  getStatus(): UdpLanBeaconStatus {
    return {
      active: this.active,
      service: 'phongtinhoc',
      serverName: this.serverName,
      roomName: this.roomName,
      roomCode: this.roomCode,
      ip: this.currentHost,
      host: this.currentHost,
      wsPort: this.wsPort,
      wsPath: this.wsPath,
      udpPort: this.udpPort,
      intervalMs: this.intervalMs,
      broadcastTargets: [...this.broadcastTargets],
      candidates: this.candidates.map((c) => ({ ...c })),
      packetsSent: this.packetsSent,
      lastSentAt: this.lastSentAt,
    };
  }
}
