import React, { useEffect, useState } from 'react';
import { Lock, MessageSquareText, X } from 'lucide-react';
import { DEFAULT_LOCK_MESSAGE } from '../../logic/contracts';

interface LockMessageModalProps {
  open: boolean;
  initialMessage: string;
  targetCount: number;
  hasLockedTarget: boolean;
  onClose: () => void;
  onSaveOnly: (message: string) => void;
  onSaveAndLock: (message: string) => void;
}

const PRESET_MESSAGES = [
  DEFAULT_LOCK_MESSAGE,
  'Các em tạm dừng thao tác, nhìn lên bảng theo dõi bài giảng mẫu.',
  'Chuẩn bị chuyển sang phần kiểm tra trắc nghiệm, vui lòng giữ trật tự.',
];

export const LockMessageModal: React.FC<LockMessageModalProps> = ({
  open,
  initialMessage,
  targetCount,
  hasLockedTarget,
  onClose,
  onSaveOnly,
  onSaveAndLock,
}) => {
  const [message, setMessage] = useState(initialMessage);

  useEffect(() => {
    if (open) setMessage(initialMessage);
  }, [open, initialMessage]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-lg rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Lock className="h-4 w-4 text-amber-600" />
            <span>Thông điệp hiển thị khi khóa máy trạm</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-200 mb-1.5">
              Nội dung thông điệp gửi tới {targetCount} máy mục tiêu:
            </label>
            <textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              placeholder={DEFAULT_LOCK_MESSAGE}
            />
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <MessageSquareText className="h-3.5 w-3.5" />
              <span>Mẫu thông điệp nhanh:</span>
            </div>
            <div className="space-y-1.5">
              {PRESET_MESSAGES.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setMessage(preset)}
                  className="w-full text-left rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-1.5 text-slate-700 dark:text-slate-200 hover:border-blue-500 transition-colors"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-200 dark:border-slate-700 px-3 py-1.5 font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={() => {
                onSaveOnly(message);
                onClose();
              }}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              {hasLockedTarget ? 'Cập nhật trên máy đang khóa' : 'Lưu thông điệp'}
            </button>
            <button
              type="button"
              onClick={() => {
                onSaveAndLock(message);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 hover:bg-amber-700 px-3.5 py-1.5 font-medium text-white whitespace-nowrap shrink-0"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Áp dụng &amp; Khóa ngay</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
