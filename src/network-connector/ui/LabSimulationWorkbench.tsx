import React, { useEffect, useState } from 'react';
import {
  Activity,
  AppWindow,
  ArrowLeft,
  Cable,
  Eraser,
  EyeOff,
  FileText,
  FolderSync,
  Globe,
  GlobeLock,
  Keyboard,
  Lock,
  Maximize2,
  MessageSquare,
  Monitor,
  Network,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  Router,
  Send,
  Server,
  Settings,
  Trash2,
  Unplug,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { clientAgentManager } from '../../client-agent/logic/client-agent.service';
import { DEFAULT_LOCK_MESSAGE } from '../../class-management/logic/contracts';
import { serverNodeService } from '../../server-node/logic/server-node.service';
import {
  triggerManualPulse,
  useClientAgents,
  useConnectionLogs,
  useServerNodeState,
  useTransportFaults,
  useTransportPackets,
} from '../logic/bridge';
import {
  DiscoveryMode,
  IndependentClientNodeState,
  TransportType,
} from '../logic/contracts';
import { transportChannel } from '../logic/transport-channel';

interface LabSimulationWorkbenchProps {
  open: boolean;
  onClose: () => void;
  onOpenRoomSettings: () => void;
}

type InspectorTab = 'all' | 'control' | 'data' | 'logs';
type ServerPanelTab = 'messaging' | 'quick_controls';

const PRESET_QUICK_LAUNCH = [
  { type: 'app' as const, label: 'Scratch 3.0', target: 'Scratch 3.0' },
  { type: 'app' as const, label: 'Python IDLE', target: 'Python IDLE' },
  { type: 'url' as const, label: 'OLM.vn', target: 'olm.vn' },
  { type: 'url' as const, label: 'Khan Academy', target: 'vi.khanacademy.org' },
];

export const LabSimulationWorkbench: React.FC<LabSimulationWorkbenchProps> = ({
  open,
  onClose,
  onOpenRoomSettings,
}) => {
  const server = useServerNodeState();
  const clients = useClientAgents();
  const faults = useTransportFaults();
  const packets = useTransportPackets();
  const logs = useConnectionLogs();

  const [focusedClientId, setFocusedClientId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('all');
  const [serverPanelTab, setServerPanelTab] =
    useState<ServerPanelTab>('messaging');
  const [serverRenameDraft, setServerRenameDraft] = useState(
    server.config.serverName
  );
  const [testMsgDraft, setTestMsgDraft] = useState(
    'Kiểm tra kết nối — Các em mở bài thực hành nhé!'
  );
  const [clientReplyDrafts, setClientReplyDrafts] = useState<
    Record<string, string>
  >({});
  const [lockMsgDraft, setLockMsgDraft] = useState(server.defaultLockMessage);
  const [launchInput, setLaunchInput] = useState('Scratch 3.0');
  const [launchKind, setLaunchKind] = useState<'app' | 'url'>('app');

  useEffect(() => {
    setServerRenameDraft(server.config.serverName);
  }, [server.config.serverName]);

  if (!open) return null;

  const focusedClient = focusedClientId
    ? clients.find((c) => c.config.clientId === focusedClientId) ?? null
    : null;

  const sessionList = Object.values(server.sessions);
  const connectedCount = clients.filter(
    (c) => c.connectionStatus === 'connected'
  ).length;
  const targetSessions = serverNodeService.resolveTargetSessions();

  const filteredPackets = packets.filter((p) => {
    if (inspectorTab === 'control') return p.lane === 'control';
    if (inspectorTab === 'data') return p.lane === 'data';
    return true;
  });

  const renderClientMonitor = (
    client: IndependentClientNodeState,
    isZoomed: boolean
  ) => {
    const isConnected = client.connectionStatus === 'connected';
    const isReconnecting = client.connectionStatus === 'reconnecting';
    const rt = client.runtime;
    const isSelectedOnServer = server.selectedClientIds.includes(
      client.config.clientId
    );
    const replyDraft =
      clientReplyDrafts[client.config.clientId] ??
      `Em ở ${client.config.machineCode} đã nhận được thông báo`;

    const statusText = isConnected
      ? `Đã kết nối với máy chủ (${client.connectedServerName ?? client.config.targetServerName})`
      : isReconnecting
      ? `Chưa kết nối với máy chủ — Đang tự dò tìm & kết nối lại tới "${client.config.targetServerName}"...`
      : `Chưa kết nối với máy chủ (${client.lastDisconnectReason ?? 'Đang chờ tự kết nối lại'})`;

    const statusTone = isConnected
      ? 'bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
      : isReconnecting
      ? 'bg-amber-50/80 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
      : 'bg-red-50/80 dark:bg-red-950/30 text-red-700 dark:text-red-300';

    const TransportIcon =
      client.config.transport === 'LAN'
        ? Cable
        : client.config.transport === 'Wi-Fi'
        ? Wifi
        : Router;

    return (
      <div
        key={client.config.clientId}
        className={`rounded-lg border bg-white dark:bg-slate-900 flex flex-col overflow-hidden transition-colors ${
          isSelectedOnServer
            ? 'border-blue-500 ring-1 ring-blue-500/30'
            : 'border-slate-200 dark:border-slate-800'
        }`}
      >
        {/* Thanh tiêu đề màn hình máy con */}
        <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
          <div className="flex items-center gap-2 min-w-0">
            <TransportIcon className="h-3.5 w-3.5 text-slate-600 dark:text-slate-300 shrink-0" />
            <span className="font-mono font-bold text-xs text-slate-900 dark:text-slate-100">
              {client.config.machineCode}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
              {client.config.transport} · {client.config.localIp} ·{' '}
              {client.rttMs} ms
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                clientAgentManager.toggleClientLink(client.config.clientId)
              }
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                client.linkDown
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-red-300 hover:text-red-600'
              }`}
            >
              {client.linkDown ? (
                <>
                  <Wifi className="h-3 w-3" />
                  Khôi phục kết nối
                </>
              ) : (
                <>
                  <Unplug className="h-3 w-3" />
                  Ngắt kết nối
                </>
              )}
            </button>

            {isZoomed ? (
              <button
                type="button"
                onClick={() => setFocusedClientId(null)}
                className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="h-3 w-3" />
                Thu gọn
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setFocusedClientId(client.config.clientId)}
                className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 whitespace-nowrap shrink-0"
              >
                <Maximize2 className="h-3 w-3" />
                Phóng to
              </button>
            )}

            {!isZoomed && clients.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  clientAgentManager.removeVirtualClient(client.config.clientId)
                }
                className="rounded p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                title="Xóa máy con giả lập này"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Trạng thái nổi bật phía Máy con */}
        <div
          className={`px-3 py-1.5 border-b border-slate-100 dark:border-slate-800 text-[11px] font-bold ${statusTone}`}
        >
          {statusText}
        </div>

        {/* Bề mặt màn hình ảo của máy con */}
        <div
          className={`relative flex-1 flex flex-col justify-between p-3 ${
            isZoomed ? 'min-h-[320px]' : 'min-h-[210px]'
          } bg-slate-100/70 dark:bg-slate-950`}
        >
          {/* Lớp phủ Che màn hình đen */}
          {rt.blackScreen && (
            <div className="absolute inset-0 z-20 bg-slate-950 flex flex-col items-center justify-center p-4 text-center">
              <EyeOff className="h-7 w-7 text-slate-500 mb-2" />
              <div className="text-xs font-semibold text-slate-300">
                Màn hình đang bị giáo viên che đen
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Đường truyền {client.config.transport} tới máy chủ vẫn thông tuyến
              </div>
            </div>
          )}

          {/* Lớp phủ Khóa màn hình */}
          {!rt.blackScreen && rt.screenLocked && (
            <div className="absolute inset-0 z-10 bg-slate-900/90 backdrop-blur-[1px] flex flex-col items-center justify-center p-4 text-center">
              <div className="rounded-lg border border-amber-500/40 bg-amber-950/60 p-3 max-w-sm space-y-2">
                <Lock className="h-6 w-6 text-amber-400 mx-auto" />
                <div className="text-xs font-bold text-white leading-snug">
                  {rt.lockMessage || DEFAULT_LOCK_MESSAGE}
                </div>
                <div className="text-[11px] text-amber-200/80">
                  Màn hình học sinh đang khóa bởi giáo viên
                </div>
              </div>
            </div>
          )}

          {/* Thông tin phiên, Hộp nhận thông báo/lệnh & Ứng dụng */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                {client.syncedSession.studentName} · Lớp{' '}
                {client.syncedSession.className} · Ghế{' '}
                <span className="font-mono">{client.syncedSession.seatIndex}</span>
              </div>
              <div className="text-slate-500 dark:text-slate-400 font-mono">
                Đích: {client.config.targetServerName}:{client.config.port}
              </div>
            </div>

            {/* Chỉ báo thiết bị cục bộ */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] border-y border-slate-200/80 dark:border-slate-800 py-1.5">
              <span
                className={
                  rt.inputLocked
                    ? 'font-semibold text-amber-700 dark:text-amber-400'
                    : 'text-slate-600 dark:text-slate-400'
                }
              >
                Phím/Chuột: {rt.inputLocked ? 'Đang khóa' : 'Mở'}
              </span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span
                className={
                  rt.internetBlocked
                    ? 'font-semibold text-red-600 dark:text-red-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }
              >
                Internet: {rt.internetBlocked ? 'Đã chặn (Giữ LAN)' : 'Mở'}
              </span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span className="text-slate-600 dark:text-slate-400">
                Loa: {rt.muted ? 'Tắt tiếng (0%)' : `${rt.volumeLevel}%`}
              </span>
            </div>

            {/* Hộp nhận thông báo / lệnh kiểm thử từ Máy chủ */}
            <div className="rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 space-y-1">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                <span className="flex items-center gap-1">
                  <MessageSquare className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                  Hộp nhận thông báo / lệnh từ Máy chủ
                </span>
                <span className="font-mono tabular-nums text-[10px] text-slate-400">
                  {client.inboxMessages.length} tin
                </span>
              </div>
              {client.inboxMessages.length === 0 ? (
                <div className="text-[11px] text-slate-400 dark:text-slate-500">
                  Chưa có tin nhắn kiểm thử nào. Hãy bấm &ldquo;Gửi tin nhắn kiểm
                  thử&rdquo; bên khung Máy chủ.
                </div>
              ) : (
                <div className="space-y-1 max-h-20 overflow-y-auto">
                  {client.inboxMessages.slice(0, 3).map((m) => (
                    <div
                      key={m.id}
                      className="text-[11px] flex items-start justify-between gap-2 text-slate-700 dark:text-slate-300"
                    >
                      <span className="truncate">
                        <strong className="text-slate-900 dark:text-slate-100">
                          {m.from}:
                        </strong>{' '}
                        {m.text}
                      </span>
                      <span className="font-mono tabular-nums text-[10px] text-slate-400 shrink-0">
                        {new Date(m.receivedAt).toLocaleTimeString('vi-VN')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Nút gửi phản hồi kiểm thử ngược lên Máy chủ */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                clientAgentManager.sendFeedbackToServer(
                  client.config.clientId,
                  replyDraft
                );
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={replyDraft}
                onChange={(e) =>
                  setClientReplyDrafts((prev) => ({
                    ...prev,
                    [client.config.clientId]: e.target.value,
                  }))
                }
                placeholder="Nhập phản hồi gửi lên Máy chủ..."
                className="flex-1 min-w-0 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px]"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded bg-indigo-600 hover:bg-indigo-700 text-white px-2.5 py-1 text-[11px] font-medium whitespace-nowrap shrink-0"
              >
                <Send className="h-3 w-3" />
                Gửi phản hồi
              </button>
            </form>

            {/* Ứng dụng & Tệp trên máy con */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
              <div className="flex items-center gap-1.5 min-w-0 truncate">
                <AppWindow className="h-3 w-3 text-blue-600 shrink-0" />
                <span className="truncate">
                  Đang mở:{' '}
                  {rt.openApps.length > 0
                    ? rt.openApps.join(', ')
                    : 'Màn hình nền trống'}
                </span>
              </div>
              <div className="flex items-center gap-1 font-mono text-[10px] shrink-0">
                <FileText className="h-3 w-3 text-indigo-500" />
                <span>{client.syncedSession.receivedFiles.length} tệp</span>
              </div>
            </div>
          </div>

          <div className="mt-2 pt-1.5 border-t border-slate-200/70 dark:border-slate-800 flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            <span>
              LAN nội bộ: {rt.lanConnected ? 'Thông tuyến' : 'Ngắt'} · Thử lại:{' '}
              {client.reconnectAttempts}
            </span>
            <span>
              Nhịp tim:{' '}
              {new Date(rt.lastSyncedAt).toLocaleTimeString('vi-VN')}
            </span>
          </div>
        </div>

        {/* Form chỉnh cấu hình riêng khi phóng to máy con */}
        {isZoomed && (
          <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-3 space-y-2.5 text-xs">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              Cấu hình kết nối riêng trên {client.config.machineCode} (độc lập
              với Máy chủ)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Tên máy con
                </label>
                <input
                  type="text"
                  value={client.config.machineCode}
                  onChange={(e) =>
                    clientAgentManager.updateClientConfig(
                      client.config.clientId,
                      { machineCode: e.target.value }
                    )
                  }
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Máy chủ mục tiêu
                </label>
                <input
                  type="text"
                  value={client.config.targetServerName}
                  onChange={(e) =>
                    clientAgentManager.updateClientConfig(
                      client.config.clientId,
                      { targetServerName: e.target.value }
                    )
                  }
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Cổng
                </label>
                <input
                  type="number"
                  value={client.config.port}
                  onChange={(e) =>
                    clientAgentManager.updateClientConfig(
                      client.config.clientId,
                      { port: Number(e.target.value) || 8765 }
                    )
                  }
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  IP / Host dự phòng
                </label>
                <input
                  type="text"
                  value={client.config.manualServerIp}
                  onChange={(e) =>
                    clientAgentManager.updateClientConfig(
                      client.config.clientId,
                      { manualServerIp: e.target.value }
                    )
                  }
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Đường truyền
                </label>
                <select
                  value={client.config.transport}
                  onChange={(e) =>
                    clientAgentManager.updateClientConfig(
                      client.config.clientId,
                      { transport: e.target.value as TransportType }
                    )
                  }
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
                >
                  <option value="LAN">LAN</option>
                  <option value="Wi-Fi">Wi-Fi</option>
                  <option value="Khác router">Khác router</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Chế độ dò tìm trên máy con này
              </label>
              <select
                value={client.config.discoveryMode}
                onChange={(e) =>
                  clientAgentManager.updateClientConfig(
                    client.config.clientId,
                    { discoveryMode: e.target.value as DiscoveryMode }
                  )
                }
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
              >
                <option value="broadcast + subnet_scan + manual_ip">
                  Đầy đủ: Tên máy chủ + Quét subnet + IP dự phòng
                </option>
                <option value="broadcast">Chỉ Broadcast LAN</option>
                <option value="subnet_scan">Quét subnet (subnet_scan)</option>
                <option value="manual_ip">IP / Host dự phòng (manual_ip)</option>
              </select>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-40 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col overflow-hidden">
      {/* Thanh tiêu đề */}
      <header className="h-12 px-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <Network className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
          <h2 className="text-sm font-bold tracking-tight truncate">
            Kiểm thử trực quan Module Kết nối (`network-connector`) · Máy chủ ↔
            Máy con
          </h2>
          <span className="hidden md:inline text-xs font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
            · {server.config.serverName} ({server.config.hostIp}:
            {server.config.port}) · Kết nối{' '}
            <span className="font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
              {connectedCount}/{clients.length}
            </span>
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenRoomSettings}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
          >
            <Settings className="h-3.5 w-3.5" />
            Hệ thống › Cài đặt phòng
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 hover:opacity-90"
          >
            <X className="h-3.5 w-3.5" />
            Đóng kiểm thử
          </button>
        </div>
      </header>

      {/* Thanh giả lập nhanh */}
      <section className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900/70 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-slate-600 dark:text-slate-400">
            Thêm máy con:
          </span>
          <button
            type="button"
            onClick={() => clientAgentManager.addVirtualClient('LAN')}
            className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 font-medium hover:border-blue-500 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3 w-3" />
            LAN
          </button>
          <button
            type="button"
            onClick={() => clientAgentManager.addVirtualClient('Wi-Fi')}
            className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 font-medium hover:border-blue-500 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3 w-3" />
            Wi-Fi
          </button>
          <button
            type="button"
            onClick={() => clientAgentManager.addVirtualClient('Khác router')}
            className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 font-medium hover:border-blue-500 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3 w-3" />
            Khác router
          </button>

          <span className="text-slate-300 dark:text-slate-700">|</span>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              serverNodeService.updateConfig({ serverName: serverRenameDraft });
              triggerManualPulse();
            }}
            className="flex items-center gap-1.5"
          >
            <span className="font-medium text-slate-600 dark:text-slate-400">
              Đổi tên Máy chủ:
            </span>
            <input
              type="text"
              value={serverRenameDraft}
              onChange={(e) => setServerRenameDraft(e.target.value)}
              className="w-28 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 font-mono text-xs"
            />
            <button
              type="submit"
              className="rounded border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200 px-2 py-1 font-medium whitespace-nowrap shrink-0"
            >
              Áp dụng
            </button>
            {server.config.serverName !== 'phongtinhoc' && (
              <button
                type="button"
                onClick={() => {
                  serverNodeService.updateConfig({ serverName: 'phongtinhoc' });
                  triggerManualPulse();
                }}
                className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 font-mono text-[11px] whitespace-nowrap shrink-0"
              >
                Về phongtinhoc
              </button>
            )}
          </form>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              serverNodeService.setPowerStatus(
                server.powerStatus === 'running' ? 'stopped' : 'running'
              )
            }
            className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 font-medium whitespace-nowrap shrink-0 ${
              server.powerStatus === 'running'
                ? 'border-red-200 dark:border-red-900 bg-white dark:bg-slate-800 text-red-700 dark:text-red-400'
                : 'border-emerald-400 bg-emerald-600 text-white'
            }`}
          >
            {server.powerStatus === 'running' ? (
              <>
                <PowerOff className="h-3.5 w-3.5" />
                Tắt Máy chủ
              </>
            ) : (
              <>
                <Power className="h-3.5 w-3.5" />
                Bật Máy chủ
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              transportChannel.updateFaultSettings({
                roomLinkDown: !faults.roomLinkDown,
              });
              triggerManualPulse();
            }}
            className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 font-medium whitespace-nowrap shrink-0 ${
              faults.roomLinkDown
                ? 'border-emerald-400 bg-emerald-600 text-white'
                : 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
            }`}
          >
            <WifiOff className="h-3.5 w-3.5" />
            {faults.roomLinkDown ? 'Khôi phục mạng phòng' : 'Ngắt mạng cả phòng'}
          </button>

          <label className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-300">
            <span>Trễ +{faults.extraLatencyMs}ms</span>
            <input
              type="range"
              min={0}
              max={400}
              step={20}
              value={faults.extraLatencyMs}
              onChange={(e) =>
                transportChannel.updateFaultSettings({
                  extraLatencyMs: Number(e.target.value),
                })
              }
              className="w-16"
            />
          </label>

          <label className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-300">
            <span>Rớt {faults.packetLossPct}%</span>
            <input
              type="range"
              min={0}
              max={40}
              step={5}
              value={faults.packetLossPct}
              onChange={(e) =>
                transportChannel.updateFaultSettings({
                  packetLossPct: Number(e.target.value),
                })
              }
              className="w-16"
            />
          </label>

          <button
            type="button"
            onClick={triggerManualPulse}
            className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 font-medium hover:border-blue-500 whitespace-nowrap shrink-0"
          >
            <Activity className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            Nhịp Heartbeat
          </button>
        </div>
      </section>

      {/* Vùng làm việc song song: Trái = Máy chủ, Phải = Nhiều Máy con */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Cột trái: Phía Máy chủ */}
          <div className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Server
                  className={`h-4 w-4 shrink-0 ${
                    server.powerStatus === 'running'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                    MÁY CHỦ ·{' '}
                    <span className="font-mono">{server.config.serverName}</span>
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                    {server.config.hostIp}:{server.config.port} ·{' '}
                    {server.config.roomCode}
                  </div>
                </div>
              </div>
              <span
                className={`text-[11px] font-bold whitespace-nowrap ${
                  server.powerStatus === 'running'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {server.powerStatus === 'running'
                  ? 'Đang hoạt động'
                  : 'Đang tạm dừng'}
              </span>
            </div>

            <div className="p-3.5 space-y-3 text-xs">
              {/* Phạm vi máy nhận lệnh */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 px-2.5 py-2">
                <span className="text-[11px] text-slate-600 dark:text-slate-300">
                  Đối tượng gửi:{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {server.selectedClientIds.length > 0
                      ? `${server.selectedClientIds.length} máy con đang chọn`
                      : `Toàn bộ máy đang kết nối (${targetSessions.length})`}
                  </strong>
                </span>
                {server.selectedClientIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => serverNodeService.setSelectedClientIds([])}
                    className="text-[11px] text-blue-600 dark:text-blue-400 font-medium hover:underline whitespace-nowrap shrink-0"
                  >
                    Gửi toàn bộ
                  </button>
                )}
              </div>

              {/* Tab chuyển nhanh giữa Gửi tin nhắn kiểm thử & 8 Điều khiển nhanh */}
              <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 pb-2">
                <button
                  type="button"
                  onClick={() => setServerPanelTab('messaging')}
                  className={`rounded px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    serverPanelTab === 'messaging'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Tin nhắn kiểm thử &amp; ACK
                </button>
                <button
                  type="button"
                  onClick={() => setServerPanelTab('quick_controls')}
                  className={`rounded px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    serverPanelTab === 'quick_controls'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  8 Điều khiển nhanh phòng máy
                </button>
              </div>

              {serverPanelTab === 'messaging' ? (
                <div className="space-y-3">
                  {/* Khung gửi lệnh / tin nhắn kiểm thử */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      serverNodeService.dispatchTestMessage(testMsgDraft);
                    }}
                    className="space-y-2"
                  >
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      Gửi tin nhắn / PING kiểm thử tới máy con (kèm nhật ký ACK):
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={testMsgDraft}
                        onChange={(e) => setTestMsgDraft(e.target.value)}
                        placeholder="Nhập nội dung kiểm thử gửi xuống máy con..."
                        className="flex-1 min-w-0 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 rounded bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0"
                      >
                        <Send className="h-3.5 w-3.5" />
                        Gửi kiểm thử
                      </button>
                    </div>
                  </form>

                  {/* Nhật ký phản hồi ACK & phản hồi từ máy con */}
                  <div className="rounded-md border border-slate-200 dark:border-slate-800 p-2.5 space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      Nhật ký phản hồi (ACK &amp; Phản hồi từ Máy con):
                    </div>
                    {server.ackLogs.length === 0 ? (
                      <div className="text-[11px] text-slate-400">
                        Chưa có phản hồi ACK. Hãy bấm &ldquo;Gửi kiểm thử&rdquo;
                        hoặc nút &ldquo;Gửi phản hồi&rdquo; ở khung Máy con.
                      </div>
                    ) : (
                      <div className="space-y-1 max-h-36 overflow-y-auto">
                        {server.ackLogs.slice(0, 8).map((ack) => (
                          <div
                            key={ack.id}
                            className="flex items-center justify-between gap-2 text-[11px] border-b border-slate-100 dark:border-slate-800/80 pb-1 last:border-0 last:pb-0"
                          >
                            <div className="min-w-0 truncate">
                              <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                                [{ack.kind}] {ack.fromMachineCode}:
                              </span>{' '}
                              <span className="text-slate-700 dark:text-slate-300">
                                {ack.message}
                              </span>
                            </div>
                            <span className="font-mono tabular-nums text-[10px] text-slate-400 shrink-0">
                              {ack.rttMs}ms
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Thông điệp khi khóa màn hình máy con:
                    </label>
                    <input
                      type="text"
                      value={lockMsgDraft}
                      onChange={(e) => {
                        setLockMsgDraft(e.target.value);
                        serverNodeService.setDefaultLockMessage(e.target.value);
                      }}
                      className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
                    />
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        serverNodeService.dispatchQuickControl('lock_screen', {
                          lockMessage: lockMsgDraft,
                        })
                      }
                      className="flex items-center gap-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-2 font-medium hover:border-amber-500 text-left whitespace-nowrap shrink-0"
                    >
                      <Lock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                      <span className="truncate">Khóa máy</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        serverNodeService.dispatchQuickControl('black_screen')
                      }
                      className="flex items-center gap-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-2 font-medium hover:border-slate-500 text-left whitespace-nowrap shrink-0"
                    >
                      <EyeOff className="h-3.5 w-3.5 text-slate-700 dark:text-slate-300 shrink-0" />
                      <span className="truncate">Che màn</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        serverNodeService.dispatchQuickControl('lock_input')
                      }
                      className="flex items-center gap-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-2 font-medium hover:border-amber-500 text-left whitespace-nowrap shrink-0"
                    >
                      <Keyboard className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                      <span className="truncate">Phím/Chuột</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        serverNodeService.dispatchQuickControl('toggle_internet')
                      }
                      className="flex items-center gap-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-2 font-medium hover:border-red-500 text-left whitespace-nowrap shrink-0"
                    >
                      <GlobeLock className="h-3.5 w-3.5 text-red-600 dark:text-red-400 shrink-0" />
                      <span className="truncate">Internet</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        serverNodeService.dispatchQuickControl('toggle_mute')
                      }
                      className="flex items-center gap-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-2 font-medium hover:border-blue-500 text-left whitespace-nowrap shrink-0"
                    >
                      <Activity className="h-3.5 w-3.5 text-slate-700 dark:text-slate-300 shrink-0" />
                      <span className="truncate">Tắt/Mở loa</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        serverNodeService.dispatchQuickControl('cleanup_apps', {
                          cleanupMode: 'immediate',
                        })
                      }
                      className="flex items-center gap-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-2 font-medium hover:border-blue-500 text-left whitespace-nowrap shrink-0"
                    >
                      <Eraser className="h-3.5 w-3.5 text-slate-700 dark:text-slate-300 shrink-0" />
                      <span className="truncate">Dọn ứng dụng</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        serverNodeService.dispatchQuickControl('refresh_state')
                      }
                      className="flex items-center gap-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-2 font-medium hover:border-emerald-500 text-left whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="truncate">Làm mới</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        serverNodeService.pushSessionDataToClients([
                          'Bai_tap_Tuan12.sb3',
                          'De_thuc_hanh.pdf',
                        ])
                      }
                      className="flex items-center gap-1.5 rounded border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 px-2 py-2 font-medium text-indigo-800 dark:text-indigo-200 hover:border-indigo-500 text-left whitespace-nowrap shrink-0"
                    >
                      <FolderSync className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">Đẩy dữ liệu</span>
                    </button>
                  </div>

                  <div className="rounded-md border border-slate-200 dark:border-slate-800 p-2 space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {PRESET_QUICK_LAUNCH.map((item) => (
                        <button
                          key={item.label}
                          type="button"
                          onClick={() =>
                            serverNodeService.dispatchQuickControl(
                              'quick_launch',
                              {
                                launchType: item.type,
                                appName: item.label,
                                launchTarget: item.target,
                              }
                            )
                          }
                          className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-[11px] font-medium hover:border-blue-500 whitespace-nowrap shrink-0"
                        >
                          {item.type === 'url' ? (
                            <Globe className="h-3 w-3 text-indigo-500" />
                          ) : (
                            <AppWindow className="h-3 w-3 text-blue-600" />
                          )}
                          {item.label}
                        </button>
                      ))}
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!launchInput.trim()) return;
                        serverNodeService.dispatchQuickControl('quick_launch', {
                          launchType: launchKind,
                          appName: launchInput.trim(),
                          launchTarget: launchInput.trim(),
                        });
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <select
                        value={launchKind}
                        onChange={(e) =>
                          setLaunchKind(e.target.value as 'app' | 'url')
                        }
                        className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[11px]"
                      >
                        <option value="app">App</option>
                        <option value="url">Web</option>
                      </select>
                      <input
                        type="text"
                        value={launchInput}
                        onChange={(e) => setLaunchInput(e.target.value)}
                        className="flex-1 min-w-0 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[11px]"
                      />
                      <button
                        type="submit"
                        className="rounded bg-blue-600 text-white px-2.5 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 hover:bg-blue-700"
                      >
                        Mở nhanh
                      </button>
                    </form>
                  </div>
                </div>
              )}

              {/* Bảng danh sách máy con kết nối (ConnectedClientSessions) */}
              <div>
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                  Danh sách máy con kết nối (Nhấn vào dòng để chọn/bỏ chọn gửi
                  lệnh):
                </div>
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                        <th className="px-2 py-1.5 font-semibold">Máy con</th>
                        <th className="px-2 py-1.5 font-semibold">IP</th>
                        <th className="px-2 py-1.5 font-semibold">Kết nối</th>
                        <th className="px-2 py-1.5 font-semibold text-right">
                          Độ trễ
                        </th>
                        <th className="px-2 py-1.5 font-semibold">Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {sessionList.length === 0 ? (
                        <tr>
                          <td
                            colSpan={5}
                            className="px-2.5 py-3 text-center text-slate-400"
                          >
                            Chưa có máy con nào gửi gói HELLO tới máy chủ.
                          </td>
                        </tr>
                      ) : (
                        sessionList.map((s) => {
                          const selected = server.selectedClientIds.includes(
                            s.clientId
                          );
                          const stColor =
                            s.status === 'connected'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : s.status === 'reconnecting'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-red-600 dark:text-red-400';
                          const stLabel =
                            s.status === 'connected'
                              ? 'Đã kết nối'
                              : s.status === 'reconnecting'
                              ? 'Đang kết nối lại'
                              : 'Chưa kết nối với máy chủ';

                          return (
                            <tr
                              key={s.clientId}
                              onClick={() =>
                                serverNodeService.toggleClientSelection(
                                  s.clientId
                                )
                              }
                              className={`cursor-pointer transition-colors ${
                                selected
                                  ? 'bg-blue-50/80 dark:bg-blue-950/40'
                                  : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                              }`}
                            >
                              <td className="px-2 py-1.5 font-mono font-semibold">
                                {s.machineCode}
                              </td>
                              <td className="px-2 py-1.5 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                                {s.ip}
                              </td>
                              <td className="px-2 py-1.5 whitespace-nowrap">
                                {s.transport}
                              </td>
                              <td className="px-2 py-1.5 font-mono tabular-nums text-right">
                                {s.rttMs} ms
                              </td>
                              <td
                                className={`px-2 py-1.5 font-semibold whitespace-nowrap ${stColor}`}
                              >
                                {stLabel}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>

          {/* Cột phải: Dàn màn hình Máy con */}
          <div className="lg:col-span-7 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                <Monitor className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span>
                  {focusedClient
                    ? `Đang xem chi tiết ${focusedClient.config.machineCode}`
                    : `Các Máy con chạy độc lập (${clients.length} máy)`}
                </span>
              </div>
              {focusedClient && (
                <button
                  type="button"
                  onClick={() => setFocusedClientId(null)}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                >
                  Xem toàn bộ {clients.length} máy con
                </button>
              )}
            </div>

            {focusedClient ? (
              renderClientMonitor(focusedClient, true)
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {clients.map((c) => renderClientMonitor(c, false))}
              </div>
            )}
          </div>
        </div>

        {/* Bảng theo dõi luồng gói tin (HELLO, HEARTBEAT, PING/MSG, RECONNECT, ACK) */}
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 overflow-x-auto">
              {(
                [
                  ['all', `Luồng gói tin (${packets.length})`],
                  [
                    'control',
                    'Làn Control (HELLO / HEARTBEAT / PING/MSG / RECONNECT / ACK)',
                  ],
                  ['data', 'Làn Data (Đồng bộ lớp & Tệp)'],
                  ['logs', `Nhật ký kết nối (${logs.length})`],
                ] as Array<[InspectorTab, string]>
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setInspectorTab(tabId)}
                  className={`rounded px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    inspectorTab === tabId
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {inspectorTab !== 'logs' && (
              <button
                type="button"
                onClick={() => transportChannel.clearPackets()}
                className="text-[11px] text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 whitespace-nowrap shrink-0"
              >
                Xóa luồng gói tin
              </button>
            )}
          </div>

          <div className="max-h-56 overflow-y-auto">
            {inspectorTab === 'logs' ? (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-[11px]">
                {logs.length === 0 ? (
                  <div className="p-4 text-center text-slate-400">
                    Chưa có nhật ký sự kiện kết nối.
                  </div>
                ) : (
                  logs.map((log) => {
                    const tone =
                      log.level === 'error'
                        ? 'text-red-600 dark:text-red-400'
                        : log.level === 'warn'
                        ? 'text-amber-700 dark:text-amber-400'
                        : log.level === 'success'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-700 dark:text-slate-300';
                    return (
                      <div
                        key={log.id}
                        className="px-3.5 py-1.5 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-[10px] text-slate-400 shrink-0">
                            [{log.source}]
                          </span>
                          <span className={`font-medium truncate ${tone}`}>
                            {log.message}
                          </span>
                        </div>
                        <span className="font-mono tabular-nums text-[10px] text-slate-400 shrink-0">
                          {new Date(log.timestamp).toLocaleTimeString('vi-VN')}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="px-3 py-1.5 font-semibold">Thời gian</th>
                    <th className="px-3 py-1.5 font-semibold">Làn</th>
                    <th className="px-3 py-1.5 font-semibold">Loại gói</th>
                    <th className="px-3 py-1.5 font-semibold">Nguồn → Đích</th>
                    <th className="px-3 py-1.5 font-semibold text-right">
                      Độ trễ
                    </th>
                    <th className="px-3 py-1.5 font-semibold">Nội dung</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredPackets.slice(0, 45).map((pkt) => (
                    <tr
                      key={pkt.packetId}
                      className={
                        pkt.dropped
                          ? 'bg-red-50/50 dark:bg-red-950/20'
                          : 'bg-white dark:bg-slate-900'
                      }
                    >
                      <td className="px-3 py-1 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                        {new Date(pkt.timestamp).toLocaleTimeString('vi-VN')}
                      </td>
                      <td className="px-3 py-1 font-mono font-semibold whitespace-nowrap">
                        <span
                          className={
                            pkt.lane === 'control'
                              ? 'text-blue-700 dark:text-blue-400'
                              : 'text-indigo-700 dark:text-indigo-400'
                          }
                        >
                          {pkt.lane}
                        </span>
                      </td>
                      <td className="px-3 py-1 font-mono font-semibold whitespace-nowrap">
                        {pkt.packetType}
                      </td>
                      <td className="px-3 py-1 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {pkt.fromNode} → {pkt.toNode}
                      </td>
                      <td className="px-3 py-1 font-mono tabular-nums text-right whitespace-nowrap">
                        {pkt.rttMs} ms
                      </td>
                      <td className="px-3 py-1">
                        {pkt.dropped ? (
                          <span className="font-semibold text-red-600 dark:text-red-400">
                            RỚT GÓI: {pkt.dropReason}
                          </span>
                        ) : (
                          <span className="text-slate-700 dark:text-slate-300">
                            {pkt.summary}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
