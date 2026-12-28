import {
  ActivityPluginManifest,
  BaseGameModule,
  BaseLearningTool,
} from '../../../../core/base-modules/BaseLearningModule';

export class JigsawPuzzleGame extends BaseGameModule {
  readonly manifest: ActivityPluginManifest = {
    id: 'jigsaw-puzzle-hardware',
    title: 'Trò chơi ghép hình — Linh kiện máy tính',
    type: 'game',
    version: '1.0.0',
    author: 'LapManager Plugin SDK',
    subject: 'Tin học',
    gradeRange: 'Khối 3–5',
    maxScore: 100,
    description:
      'Sắp xếp đúng thứ tự 4 mảnh ghép phần cứng (CPU, RAM, Ổ cứng SSD, Bo mạch chủ) trong thời gian ngắn nhất.',
  };

  getPuzzlePieces(): Array<{ id: number; label: string; slotHint: string }> {
    return [
      { id: 1, label: 'Bộ xử lý (CPU)', slotHint: 'Góc trên bên trái' },
      { id: 2, label: 'Bộ nhớ RAM', slotHint: 'Góc trên bên phải' },
      { id: 3, label: 'Ổ cứng SSD', slotHint: 'Góc dưới bên trái' },
      { id: 4, label: 'Bo mạch chủ', slotHint: 'Góc dưới bên phải' },
    ];
  }
}

export class TypingCoachTool extends BaseLearningTool {
  readonly manifest: ActivityPluginManifest = {
    id: 'typing-coach-10',
    title: 'Công cụ luyện gõ 10 ngón cơ bản',
    type: 'learning_tool',
    version: '1.0.0',
    author: 'LapManager Plugin SDK',
    subject: 'Tin học',
    gradeRange: 'Khối 3–5',
    maxScore: 100,
    description: 'Luyện gõ hàng phím cơ sở và lưu cấu hình tốc độ WPM theo từng máy.',
  };
}

export const jigsawPuzzlePlugin = new JigsawPuzzleGame();
export const typingCoachPlugin = new TypingCoachTool();
