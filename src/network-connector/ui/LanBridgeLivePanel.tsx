import React, { useCallback, useEffect, useState } from 'react';
import {
  Eye,
  EyeOff,
  PanelTop,
  PictureInPicture2,
  Radio,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
} from 'lucide-react';
import { StudentAgentUiMode } from '../lan-bridge/protocol';

interface BridgeSessionItem {
  clientId: string;
  machineName: string;
  ipAddress: string;
  status: 'online' | 'offline';
  uiMode: StudentAgentUiMode;
  hiddenByAgent: boolean;
  hideReason?: string;
}

interface BridgeStatusResponse {
  endpoint: string;
  port: number;
  wsPath: string;
  running: boolean;
  onlineCount: number;
  hiddenCount: number;
  totalSessions: number;
  heartbeatIntervalMs: number;
  offlineTimeoutMs: number;
  beacon: {
    active: boolean;
    serverName?: string;
    roomName: string;
    roomCode?: string;
    ip?: string;
    host: string;
    wsPort: number;
    wsPath: string;
    udpPort: number;
    packetsSent: number;
    candidates?: Array<{ name: string; address: string }>;
  } | null;
  firewall: {
    status: string;
    message: string;
    port: number;
    profile: string;
  } | null;
  counters: {
    packetsIn: number;
    packetsOut: number;
    alertsCount: number;
  };
  sessions: BridgeSessionItem[];
}

const UI_MODE_LABELS: Record<StudentAgentUiMode, string> = {
  top_bar: 'Thanh trên',
  corner_widget: 'Góc màn hình',
  hidden: 'Đang ẩn',
};

function getCandidateBaseUrls(): string[] {
  if (typeof window === 'undefined') return [''];
  const host = window.location.hostname || 'localhost';
  return ['', `http://${host}:8765`];
}

export const LanBridgeLivePanel: React.FC = () => {
  const [status, setStatus] = useState<BridgeStatusResponse | null>(null);
  const [activeBaseUrl, setActiveBaseUrl] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const showTempNotice = (text: string) => {
    setNotice(text);
    window.setTimeout(() => setNotice(null), 3200);
  };

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    try {
      for (const base of getCandidateBaseUrls()) {
        try {
          const res = await fetch(`${base}/api/lan-bridge/status`, {
            method: 'GET',
            headers: { Accept: 'application/json' },
          });
          if (res.ok) {
            const contentType = res.headers.get('content-type') || '';
            if (contentType.includes('application/json')) {
              const data = (await res.json()) as BridgeStatusResponse;
              if (typeof data.endpoint === 'string') {
                setActiveBaseUrl(base);
                setStatus(data);
                return;
              }
            }
          }
        } catch {
          // Thử URL dự phòng tiếp theo
        }
      }
      setStatus(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
    const timer = window.setInterval(() => {
      void fetchStatus();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [fetchStatus]);

  const sendUiMode = async (
    uiMode: StudentAgentUiMode,
    targetMachineIds?: string[],
    label?: string
  ) => {
    try {
      const res = await fetch(`${activeBaseUrl}/api/lan-bridge/ui-mode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uiMode,
          targetMachineIds,
          noticeText:
            uiMode === 'hidden'
              ? ''
              : 'Giáo viên đã gọi lại giao diện điều phối lớp học.',
        }),
      });
      if (!res.ok) {
        showTempNotice('Không gửi được lệnh display.sync tới LAN Bridge.');
        return;
      }
      const data = (await res.json()) as { sentCount: number };
      showTempNotice(
        `Đã gửi display.sync (${UI_MODE_LABELS[uiMode]}) tới ${data.sentCount} máy${label ? ` (${label})` : ''}.`
      );
      void fetchStatus();
    } catch {
      showTempNotice('Mất kết nối tới LAN Bridge cục bộ.');
    }
  };

  const recallHidden = async (uiMode: 'top_bar' | 'corner_widget') => {
    try {
      const res = await fetch(`${activeBaseUrl}/api/lan-bridge/recall-hidden`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uiMode,
          noticeText: 'Giáo viên đã mở lại thanh công cụ máy con.',
        }),
      });
      if (!res.ok) {
        showTempNotice('Không gọi lại được các máy đang ẩn.');
        return;
      }
      const data = (await res.json()) as { sentCount: number };
      showTempNotice(
        `Đã gọi lại ${data.sentCount} máy đang ẩn về chế độ ${UI_MODE_LABELS[uiMode]}.`
      );
      void fetchStatus();
    } catch {
      showTempNotice('Mất kết nối tới LAN Bridge cục bộ.');
    }
  };

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
        <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
          <Radio
            className={`h-3.5 w-3.5 ${
              status?.running ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
            }`}
          />
          LAN Bridge &amp; Gọi lại giao diện máy con (display.sync)
        </div>
        <button
          type="button"
          onClick={() => void fetchStatus()}
          disabled={loading}
          className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          Làm mới
        </button>
      </div>

      {!status ? (
        <div className="rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200">
          Chưa phát hiện tiến trình <strong>LAN WebSocket Bridge</strong> trên cổng{' '}
          <span className="font-mono">8765</span>. Để chạy đồng thời giao diện quản lý, UDP
          LAN Beacon và WebSocket Bridge, hãy chạy{' '}
          <span className="font-mono font-semibold">npm run start:lan</span> (hoặc{' '}
          <span className="font-mono font-semibold">scripts/start-phongtinhoc-lan.bat</span>{' '}
          trên Windows).
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
            <div className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 px-2.5 py-2">
              <div className="text-slate-500 dark:text-slate-400">WebSocket Bridge (0.0.0.0:{status.port})</div>
              <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                {status.beacon?.host ? `ws://${status.beacon.host}:${status.port}${status.wsPath}` : status.endpoint}
              </div>
              <div className="text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                Online: {status.onlineCount} · Đang ẩn: {status.hiddenCount}
              </div>
            </div>

            <div className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 px-2.5 py-2">
              <div className="text-slate-500 dark:text-slate-400">UDP LAN Beacon</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {status.beacon?.active
                  ? `Đang phát (udp/${status.beacon.udpPort}) · ${status.beacon.serverName || status.beacon.roomName}`
                  : 'Đang tắt'}
              </div>
              <div className="text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums truncate">
                {(status.beacon?.ip || status.beacon?.host || '-')} · {status.beacon?.roomCode || 'PTH01'} · {status.beacon?.packetsSent ?? 0} gói
              </div>
            </div>

            <div className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 px-2.5 py-2">
              <div className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                {status.firewall?.status === 'created' || status.firewall?.status === 'already_exists' ? (
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                )}
                Windows Firewall (TCP {status.port})
              </div>
              <div className="font-medium text-slate-800 dark:text-slate-200 mt-0.5 line-clamp-2">
                {status.firewall?.message || 'Chưa kiểm tra'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void sendUiMode('top_bar')}
              className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-2.5 py-1.5 text-[11px] font-medium text-blue-800 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/50"
            >
              <PanelTop className="h-3.5 w-3.5" />
              Đồng bộ Thanh trên (top_bar)
            </button>
            <button
              type="button"
              onClick={() => void sendUiMode('corner_widget')}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              <PictureInPicture2 className="h-3.5 w-3.5" />
              Thu gọn Góc màn hình (corner_widget)
            </button>
            <button
              type="button"
              onClick={() => void sendUiMode('hidden')}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              <EyeOff className="h-3.5 w-3.5" />
              Ẩn toàn bộ (hidden)
            </button>
            {status.hiddenCount > 0 && (
              <button
                type="button"
                onClick={() => void recallHidden('top_bar')}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 text-[11px] font-semibold"
              >
                <Eye className="h-3.5 w-3.5" />
                Gọi lại {status.hiddenCount} máy đang ẩn
              </button>
            )}
          </div>

          {notice && (
            <div className="rounded border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1.5 text-[11px] text-emerald-800 dark:text-emerald-200">
              {notice}
            </div>
          )}

          {status.sessions.length > 0 && (
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                    <th className="px-2 py-1.5 font-semibold">Máy</th>
                    <th className="px-2 py-1.5 font-semibold">IP</th>
                    <th className="px-2 py-1.5 font-semibold">Kết nối</th>
                    <th className="px-2 py-1.5 font-semibold">Chế độ UI</th>
                    <th className="px-2 py-1.5 font-semibold text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {status.sessions.map((s) => (
                    <tr key={s.clientId} className="bg-white dark:bg-slate-900">
                      <td className="px-2 py-1.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {s.machineName}
                      </td>
                      <td className="px-2 py-1.5 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {s.ipAddress}
                      </td>
                      <td className="px-2 py-1.5">
                        <span
                          className={
                            s.status === 'online'
                              ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }
                        >
                          {s.status === 'online' ? 'Online' : 'Offline'}
                        </span>
                      </td>
                      <td className="px-2 py-1.5">
                        <span
                          className={
                            s.uiMode === 'hidden'
                              ? 'font-semibold text-amber-700 dark:text-amber-400'
                              : 'text-slate-700 dark:text-slate-300'
                          }
                        >
                          {UI_MODE_LABELS[s.uiMode]}
                          {s.hiddenByAgent ? ' (tự ẩn)' : ''}
                        </span>
                      </td>
                      <td className="px-2 py-1.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={s.status !== 'online'}
                          onClick={() =>
                            void sendUiMode(
                              s.uiMode === 'hidden' ? 'top_bar' : 'corner_widget',
                              [s.clientId],
                              s.machineName
                            )
                          }
                          className="rounded border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[10px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
                        >
                          {s.uiMode === 'hidden' ? 'Gọi lại' : 'Thu gọn'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
