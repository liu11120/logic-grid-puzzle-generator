/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface CellCoords {
  colId: string; // e.g., "A", "B", "C"
  rowId: string; // e.g., "row1", "row2"
}

export interface ClueRelation {
  coords: CellCoords;
  value: string;
}

export interface Clue {
  id: number;
  text: string;
  isInitial: boolean; // 是否初始显示
  linkedCells: {
    colId: string;
    rowId: string;
    value: string;
  }[]; // 解锁此线索相关的条件 (例如开局关联格，或完成相应格子会产生关联)
  clearCondition: {
    // 消失/完成条件：哪些格子的值等于对应的值时，此线索判定为完成/消失
    cells: { colId: string; rowId: string; value: string }[];
  };
}

export type ApiProvider = "gemini-native" | "gemini-official" | "openai-compatible";

export interface RuntimeApiConfig {
  provider: ApiProvider;
  apiKey: string;
  apiBaseUrl: string;
  apiPath: string;
  textModel: string;
  imageModel: string;
}

export interface CellAssignment {
  colId: string;
  rowId: string;
}

export interface LinkedCellGroup {
  id: string;
  color: string;
  cells: CellAssignment[];
}

export interface SplitCellConfig {
  colId: string;
  rowId: string;
  answers: [string, string];
}

export interface LockedCellConfig {
  colId: string;
  rowId: string;
  requiredFilledCount: number;
}

export interface LevelSpecialCells {
  linkedGroups?: LinkedCellGroup[];
  splitCells?: SplitCellConfig[];
  lockedCells?: LockedCellConfig[];
}

export interface ThemeSummary {
  theme: string;
  themeCn: string;
  levelCount: number;
  columnNames: { value: string; count: number }[];
  rowNames: { value: string; count: number }[];
  elements: { value: string; count: number }[];
  cluePatterns: { pattern: string; count: number }[];
}

export interface ThemeDataSheet {
  theme: string;
  themeCn: string;
  columnElements: { value: string; count: number }[];
  rowElements: { value: string; count: number }[];
  cellElements: { value: string; count: number }[];
  clueTemplates: { template: string; count: number }[];
}

export interface AggregateDataSheet {
  columnElements: { value: string; count: number }[];
  rowElements: { value: string; count: number }[];
  cellElements: { value: string; count: number }[];
  clueTemplates: { template: string; count: number }[];
}

export interface AppSaveData {
  levels: Level[];
  selectedLevelId: number;
  displayLanguage: "zh" | "en";
  levelTranslations: Record<number, { zh?: Level; en?: Level }>;
  gridState: Record<string, Record<string, string>>;
  splitCellState: Record<string, [string, string]>;
  savedAt: string;
}

export interface Level {
  id: number;
  sourceLevelId?: number;
  difficulty: "Onboarding" | "Easy" | "Normal" | "Hard";
  theme: string;
  themeCn: string;
  
  // Grid properties
  columns: { id: string; name: string }[]; // A, B, C... e.g. [{id: 'A', name: 'Joyce'}, {id: 'B', name: 'Bob'}]
  rows: { id: string; name: string }[];    // e.g. [{id: 'row1', name: 'Surname'}, {id: 'row2', name: 'Nationality'}]
  
  // Available choices per row to solve the grid
  choices: Record<string, string[]>; // e.g., { "row1": ["Miller", "Davis"], "row2": ["American", "British"] }
  
  // Solutions
  solutions: Record<string, Record<string, string>>; // e.g., { "A": { "row1": "Miller", "row2": "American" } }

  clues: Clue[];
  
  initialRevealedCells?: Record<string, Record<string, string>>; // 已知格子
  specialCells?: LevelSpecialCells;
}

export interface LevelValidationReport {
  levelId: number;
  theme: string;
  themeCn: string;
  status: "pass" | "warning" | "error";
  issues: string[];
}
