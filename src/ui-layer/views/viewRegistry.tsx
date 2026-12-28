import React from 'react';
import { ClassManagementShell } from '../../class-management/ui/ClassManagementShell';
import { ActivitiesHubView } from './ActivitiesHubView';
import { ClassroomSeatingView } from './ClassroomSeatingView';
import { FileExchangeView } from './FileExchangeView';
import { GradebookView } from './GradebookView';
import { InteractiveLessonView } from './InteractiveLessonView';
import { LabMonitorView } from './LabMonitorView';
import { QuizExamView } from './QuizExamView';
import { ScreenBroadcastView } from './ScreenBroadcastView';
import { TechAiUpdaterView } from './TechAiUpdaterView';

const VIEW_MAP: Record<string, React.ComponentType> = {
  ClassManagementShell,
  ClassroomSeatingView,
  LabMonitorView,
  ScreenBroadcastView,
  FileExchangeView,
  GradebookView,
  InteractiveLessonView,
  QuizExamView,
  ActivitiesHubView,
  TechAiUpdaterView,
};

/**
 * Ánh xạ trường `manifest.entry` từ `domain-logic` sang thành phần View trong `ui-layer/views/`.
 * Nhờ lớp ánh xạ này, `domain-logic` không bao giờ import trực tiếp React View.
 */
export function renderModuleViewByEntry(entry: string): React.ReactNode {
  const ViewComponent = VIEW_MAP[entry];
  if (!ViewComponent) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
        Chưa tìm thấy giao diện cho entry "{entry}" trong ui-layer/views/.
      </div>
    );
  }
  return <ViewComponent />;
}
