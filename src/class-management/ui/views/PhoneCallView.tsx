import React, { useState } from 'react';
import { PhoneCall, PhoneIncoming, PhoneOff } from 'lucide-react';
import { useClassManagementBridge } from '../../logic/bridge';

/**
 * Khung giao diện vỏ cho module con: Điện thoại (`phone-call`).
 */
export const PhoneCallView: React.FC = () => {
  const { state, contextMachines, actions } = useClassManagementBridge();
  const [targetId, setTargetId] = useState<string>(
    contextMachines[0]?.id ?? 'pc_01'
  );
  const [note, setNote] = useState('');

  const { phoneCall } = state;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4 text-xs">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <PhoneCall className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            Gọi thoại hỗ trợ nhanh (LAN Audio)
          </h3>
          <span className="font-mono text-slate-500 dark:text-slate-400">
            {phoneCall.status}
          </span>
        </div>

        <div className="space-y-2">
          <label className="block font-medium text-slate-700 dark:text-slate-300">
            Chọn máy trạm cần liên hệ:
          </label>
          <select
            value={targetId}
            onChange={(e) => setTargetId(e.target.value)}
            className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
          >
            {contextMachines.map((m) => (
              <option key={m.id} value={m.id}>
                {m.code} · {m.ipAddress}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2">
          <label className="block font-medium text-slate-700 dark:text-slate-300">
            Lời nhắn thoại nhanh (tùy chọn):
          </label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="VD: Cô đang kiểm tra bài trên máy em..."
            className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              actions.phoneCall.startTeacherCall(
                [targetId],
                note.trim() || undefined
              )
            }
            disabled={phoneCall.status !== 'idle'}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 px-3.5 py-2 font-medium text-white whitespace-nowrap shrink-0"
          >
            <PhoneCall className="h-3.5 w-3.5" />
            <span>Gọi tới máy trạm</span>
          </button>

          <button
            type="button"
            onClick={() =>
              actions.phoneCall.simulateIncomingStudentCall(targetId)
            }
            disabled={phoneCall.status !== 'idle'}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 px-3.5 py-2 font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
          >
            <PhoneIncoming className="h-3.5 w-3.5 text-blue-600" />
            <span>Giả lập HS gọi lên</span>
          </button>
        </div>
      </div>

      {/* Trạng thái cuộc gọi hiện tại */}
      <div className="lg:col-span-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4 text-xs">
        <div className="border-b border-slate-100 dark:border-slate-800 pb-2.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Trạng thái phiên thoại
          </h3>
        </div>

        <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-4 space-y-2">
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {phoneCall.status === 'idle'
              ? 'Chưa có cuộc gọi nào đang mở'
              : phoneCall.status === 'ringing'
              ? phoneCall.initiatedBy === 'student'
                ? 'Đang có cuộc gọi đến từ máy học sinh...'
                : 'Đang đổ chuông tới máy học sinh...'
              : 'Đang đàm thoại hai chiều'}
          </div>
          {phoneCall.note && (
            <p className="text-slate-600 dark:text-slate-300">{phoneCall.note}</p>
          )}
          {phoneCall.targetMachineIds.length > 0 && (
            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              Máy tham gia: {phoneCall.targetMachineIds.join(', ')}
            </div>
          )}
        </div>

        {phoneCall.status !== 'idle' && (
          <div className="flex items-center gap-2">
            {phoneCall.status === 'ringing' && (
              <button
                type="button"
                onClick={() => actions.phoneCall.acceptCall()}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 hover:bg-emerald-800 px-3.5 py-2 font-medium text-white whitespace-nowrap shrink-0"
              >
                <PhoneCall className="h-3.5 w-3.5" />
                <span>Nghe máy / Kết nối</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => actions.phoneCall.endCall()}
              className="inline-flex items-center gap-1.5 rounded-md bg-red-600 hover:bg-red-700 px-3.5 py-2 font-medium text-white whitespace-nowrap shrink-0"
            >
              <PhoneOff className="h-3.5 w-3.5" />
              <span>Kết thúc cuộc gọi</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
