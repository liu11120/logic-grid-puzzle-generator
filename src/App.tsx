/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from "react";
import * as XLSX from "xlsx";
import { 
  Brain, 
  Compass, 
  RotateCcw, 
  Check, 
  Lock, 
  Unlock, 
  Lightbulb, 
  Sparkles, 
  ChevronRight, 
  AlertCircle,
  Network,
  Trash2
} from "lucide-react";
import { initialLevels } from "./data";
import { AppSaveData, Level, Clue, LevelValidationReport, RuntimeApiConfig, ThemeSummary } from "./types";

const STORAGE_PREFIX = "logic_grid_puzzle_generator";
const STORAGE_KEYS = {
  provider: `${STORAGE_PREFIX}_api_provider`,
  apiKey: `${STORAGE_PREFIX}_api_key`,
  apiBaseUrl: `${STORAGE_PREFIX}_api_base_url`,
  apiPath: `${STORAGE_PREFIX}_api_path`,
  textModel: `${STORAGE_PREFIX}_text_model`,
  imageModel: `${STORAGE_PREFIX}_image_model`,
  saveData: `${STORAGE_PREFIX}_save_data`,
} as const;

const LINK_GROUP_BORDER_STYLES: Record<string, string> = {
  indigo: "border-indigo-500 ring-2 ring-indigo-200 bg-indigo-50/20",
  emerald: "border-emerald-500 ring-2 ring-emerald-200 bg-emerald-50/20",
  amber: "border-amber-500 ring-2 ring-amber-200 bg-amber-50/20",
  rose: "border-rose-500 ring-2 ring-rose-200 bg-rose-50/20",
};

const TEXT_MODEL_OPTIONS = [
  "gemini-3.1-pro-preview",
  "gemini-3.1-flash-lite-preview",
  "gemini-3-flash-preview",
  "gpt-4o-mini",
  "gpt-4.1-mini",
  "gpt-4.1",
];

const IMAGE_MODEL_OPTIONS = [
  "gemini-3.1-pro-image-preview",
  "gemini-3.1-flash-image-preview",
  "gemini-3.0-pro-image-preview",
  "gemini-3.0-flash-image-preview",
  "gemini-3-pro-image-preview",
  "gemini-3-flash-image-preview",
  "gpt-image-1",
];

const DEFAULT_API_CONFIG: RuntimeApiConfig = {
  provider: "openai-compatible",
  apiKey: "",
  apiBaseUrl: "",
  apiPath: "/chat/completions",
  textModel: "gpt-4o-mini",
  imageModel: "gpt-image-1",
};

function safeGetStorageItem(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch (error) {
    console.warn(`Failed to read localStorage key: ${key}`, error);
    return null;
  }
}

function safeSetStorageItem(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch (error) {
    console.warn(`Failed to write localStorage key: ${key}`, error);
  }
}

function safeRemoveStorageItem(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch (error) {
    console.warn(`Failed to remove localStorage key: ${key}`, error);
  }
}

function loadRuntimeApiConfig(): RuntimeApiConfig {
  if (typeof window === "undefined") {
    return DEFAULT_API_CONFIG;
  }

  const provider = safeGetStorageItem(STORAGE_KEYS.provider);
  const apiKey = safeGetStorageItem(STORAGE_KEYS.apiKey);
  const apiBaseUrl = safeGetStorageItem(STORAGE_KEYS.apiBaseUrl);
  const apiPath = safeGetStorageItem(STORAGE_KEYS.apiPath);
  const textModel = safeGetStorageItem(STORAGE_KEYS.textModel);
  const imageModel = safeGetStorageItem(STORAGE_KEYS.imageModel);

  return {
    provider: provider === "gemini-native" || provider === "gemini-official" || provider === "openai-compatible"
      ? provider
      : DEFAULT_API_CONFIG.provider,
    apiKey: apiKey ?? DEFAULT_API_CONFIG.apiKey,
    apiBaseUrl: apiBaseUrl ?? DEFAULT_API_CONFIG.apiBaseUrl,
    apiPath: apiPath ?? DEFAULT_API_CONFIG.apiPath,
    textModel: textModel ?? DEFAULT_API_CONFIG.textModel,
    imageModel: imageModel ?? DEFAULT_API_CONFIG.imageModel,
  };
}

function persistRuntimeApiConfig(nextConfig: RuntimeApiConfig) {
  safeSetStorageItem(STORAGE_KEYS.provider, nextConfig.provider);
  safeSetStorageItem(STORAGE_KEYS.apiKey, nextConfig.apiKey);
  safeSetStorageItem(STORAGE_KEYS.apiBaseUrl, nextConfig.apiBaseUrl);
  safeSetStorageItem(STORAGE_KEYS.apiPath, nextConfig.apiPath);
  safeSetStorageItem(STORAGE_KEYS.textModel, nextConfig.textModel);
  safeSetStorageItem(STORAGE_KEYS.imageModel, nextConfig.imageModel);
}

function updateStoredConfig(
  setApiConfig: React.Dispatch<React.SetStateAction<RuntimeApiConfig>>,
  patch: Partial<RuntimeApiConfig>
) {
  setApiConfig((prev) => {
    const next = { ...prev, ...patch };
    persistRuntimeApiConfig(next);
    return next;
  });
}

function normalizeToken(text: string) {
  return text
    .replace(/[A-Za-z][A-Za-z\s'()-]*/g, "{token}")
    .replace(/[\u4e00-\u9fff]{2,}/g, "{token}")
    .replace(/\d+/g, "{n}")
    .replace(/\s+/g, " ")
    .trim();
}

function analyzeThemeLevels(levels: Level[]): ThemeSummary[] {
  const themeMap = new Map<string, Level[]>();

  levels.forEach((level) => {
    const key = `${level.theme}__${level.themeCn}`;
    const existing = themeMap.get(key) || [];
    existing.push(level);
    themeMap.set(key, existing);
  });

  return Array.from(themeMap.entries()).map(([key, groupedLevels]) => {
    const [theme, themeCn] = key.split("__");
    const columnCounts = new Map<string, number>();
    const rowCounts = new Map<string, number>();
    const elementCounts = new Map<string, number>();
    const cluePatternCounts = new Map<string, number>();

    groupedLevels.forEach((level) => {
      level.columns.forEach((column) => {
        columnCounts.set(column.name, (columnCounts.get(column.name) || 0) + 1);
        elementCounts.set(column.name, (elementCounts.get(column.name) || 0) + 1);
      });

      level.rows.forEach((row) => {
        rowCounts.set(row.name, (rowCounts.get(row.name) || 0) + 1);
        elementCounts.set(row.name, (elementCounts.get(row.name) || 0) + 1);
        level.choices[row.id]?.forEach((choice) => {
          elementCounts.set(choice, (elementCounts.get(choice) || 0) + 1);
        });
      });

      level.clues.forEach((clue) => {
        const pattern = normalizeToken(clue.text);
        cluePatternCounts.set(pattern, (cluePatternCounts.get(pattern) || 0) + 1);
      });
    });

    const toSortedArray = (map: Map<string, number>) =>
      Array.from(map.entries())
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));

    return {
      theme,
      themeCn,
      levelCount: groupedLevels.length,
      columnNames: toSortedArray(columnCounts),
      rowNames: toSortedArray(rowCounts),
      elements: toSortedArray(elementCounts),
      cluePatterns: Array.from(cluePatternCounts.entries())
        .map(([pattern, count]) => ({ pattern, count }))
        .sort((a, b) => b.count - a.count || a.pattern.localeCompare(b.pattern)),
    };
  });
}

function validateLevels(levels: Level[]): LevelValidationReport[] {
  return levels.map((level) => {
    const issues: string[] = [];
    const columnIds = new Set(level.columns.map((column) => column.id));
    const rowIds = new Set(level.rows.map((row) => row.id));

    if (!level.columns.length) {
      issues.push("缺少横列定义");
    }

    if (!level.rows.length) {
      issues.push("缺少纵列定义");
    }

    level.rows.forEach((row) => {
      const options = level.choices[row.id];
      if (!Array.isArray(options) || !options.length) {
        issues.push(`纵列 ${row.name} 缺少选项列表`);
      }
    });

    level.columns.forEach((column) => {
      const solutionRowMap = level.solutions[column.id];
      if (!solutionRowMap) {
        issues.push(`横列 ${column.name} 缺少答案映射`);
        return;
      }

      level.rows.forEach((row) => {
        const answer = solutionRowMap[row.id];
        if (!answer) {
          issues.push(`横列 ${column.name} / 纵列 ${row.name} 缺少答案值`);
        } else if (Array.isArray(level.choices[row.id]) && !level.choices[row.id].includes(answer)) {
          issues.push(`横列 ${column.name} / 纵列 ${row.name} 的答案不在选项列表中`);
        }
      });
    });

    Object.entries(level.initialRevealedCells || {}).forEach(([colId, rowMap]) => {
      if (!columnIds.has(colId)) {
        issues.push(`开局已知格引用了不存在的横列 ${colId}`);
        return;
      }

      Object.entries(rowMap).forEach(([rowId, value]) => {
        if (!rowIds.has(rowId)) {
          issues.push(`开局已知格引用了不存在的纵列 ${rowId}`);
          return;
        }

        const solutionValue = level.solutions[colId]?.[rowId];
        if (solutionValue && solutionValue !== value) {
          issues.push(`开局已知格 ${colId}/${rowId} 与标准答案不一致`);
        }
      });
    });

    level.clues.forEach((clue) => {
      clue.linkedCells.forEach((cell) => {
        if (!columnIds.has(cell.colId)) {
          issues.push(`线索 ${clue.id} 引用了不存在的横列 ${cell.colId}`);
        }
        if (!rowIds.has(cell.rowId)) {
          issues.push(`线索 ${clue.id} 引用了不存在的纵列 ${cell.rowId}`);
        }
      });

      clue.clearCondition.cells.forEach((cell) => {
        if (!columnIds.has(cell.colId)) {
          issues.push(`线索 ${clue.id} 的消失条件引用了不存在的横列 ${cell.colId}`);
        }
        if (!rowIds.has(cell.rowId)) {
          issues.push(`线索 ${clue.id} 的消失条件引用了不存在的纵列 ${cell.rowId}`);
        }
      });

      if (!clue.isInitial && !clue.linkedCells.length) {
        issues.push(`线索 ${clue.id} 是隐藏线索但没有解锁关联格`);
      }
    });

    level.specialCells?.linkedGroups?.forEach((group) => {
      if (group.cells.length < 2) {
        issues.push(`关联格组 ${group.id} 少于 2 个格子`);
      }
      group.cells.forEach((cell) => {
        if (!columnIds.has(cell.colId) || !rowIds.has(cell.rowId)) {
          issues.push(`关联格组 ${group.id} 引用了不存在的格子 ${cell.colId}/${cell.rowId}`);
        }
      });
    });

    level.specialCells?.splitCells?.forEach((cell) => {
      if (!columnIds.has(cell.colId) || !rowIds.has(cell.rowId)) {
        issues.push(`双答案格引用了不存在的格子 ${cell.colId}/${cell.rowId}`);
      }
      if (!cell.answers[0] || !cell.answers[1]) {
        issues.push(`双答案格 ${cell.colId}/${cell.rowId} 缺少两个完整答案`);
      } else {
        const rowChoices = level.choices[cell.rowId] || [];
        if (!rowChoices.includes(cell.answers[0]) || !rowChoices.includes(cell.answers[1])) {
          issues.push(`双答案格 ${cell.colId}/${cell.rowId} 的答案不在对应选项列表中`);
        }
        if (cell.answers[0] === cell.answers[1]) {
          issues.push(`双答案格 ${cell.colId}/${cell.rowId} 的两个答案重复`);
        }
      }
    });

    level.specialCells?.lockedCells?.forEach((cell) => {
      if (!columnIds.has(cell.colId) || !rowIds.has(cell.rowId)) {
        issues.push(`锁格引用了不存在的格子 ${cell.colId}/${cell.rowId}`);
      }
      if (!Number.isFinite(cell.requiredFilledCount) || cell.requiredFilledCount <= 0) {
        issues.push(`锁格 ${cell.colId}/${cell.rowId} 的解锁计数无效`);
      }
    });

    const status: LevelValidationReport["status"] =
      issues.some((issue) => issue.includes("缺少") || issue.includes("不存在") || issue.includes("无效"))
        ? "error"
        : issues.length
        ? "warning"
        : "pass";

    return {
      levelId: level.id,
      theme: level.theme,
      themeCn: level.themeCn,
      status,
      issues,
    };
  });
}


function replaceByMap(text: string, replacementMap: Map<string, string>) {
  let next = text;
  Array.from(replacementMap.entries())
    .sort((a, b) => b[0].length - a[0].length)
    .forEach(([from, to]) => {
      if (!from || from === to) {
        return;
      }

      next = next.split(from).join(to);
    });

  return next;
}

function cloneLevelWithReplacements(
  baseLevel: Level,
  nextId: number,
  nextTheme: string,
  nextThemeCn: string,
  replacementMap: Map<string, string>,
  clueRefinements?: Map<string, string>
): Level {
  const replace = (value: string) => replaceByMap(value, replacementMap);

  const clonedLevel: Level = {
    ...baseLevel,
    id: nextId,
    theme: nextTheme,
    themeCn: nextThemeCn,
    columns: baseLevel.columns.map((column) => ({
      ...column,
      name: replace(column.name),
    })),
    rows: baseLevel.rows.map((row) => ({
      ...row,
      name: replace(row.name),
    })),
    choices: Object.fromEntries(
      Object.entries(baseLevel.choices).map(([rowId, values]) => [rowId, values.map(replace)])
    ),
    solutions: Object.fromEntries(
      Object.entries(baseLevel.solutions).map(([colId, rowMap]) => [
        colId,
        Object.fromEntries(Object.entries(rowMap).map(([rowId, value]) => [rowId, replace(value)])),
      ])
    ),
    clues: baseLevel.clues.map((clue) => ({
      ...clue,
      text: clueRefinements?.get(clue.text) || replace(clue.text),
      linkedCells: clue.linkedCells.map((cell) => ({ ...cell, value: replace(cell.value) })),
      clearCondition: {
        cells: clue.clearCondition.cells.map((cell) => ({ ...cell, value: replace(cell.value) })),
      },
    })),
    initialRevealedCells: baseLevel.initialRevealedCells
      ? Object.fromEntries(
          Object.entries(baseLevel.initialRevealedCells).map(([colId, rowMap]) => [
            colId,
            Object.fromEntries(Object.entries(rowMap).map(([rowId, value]) => [rowId, replace(value)])),
          ])
        )
      : undefined,
    specialCells: baseLevel.specialCells
      ? {
          linkedGroups: baseLevel.specialCells.linkedGroups?.map((group) => ({ ...group, cells: group.cells.map((cell) => ({ ...cell })) })),
          splitCells: baseLevel.specialCells.splitCells?.map((cell) => ({ ...cell, answers: [replace(cell.answers[0]), replace(cell.answers[1])] })),
          lockedCells: baseLevel.specialCells.lockedCells?.map((cell) => ({ ...cell })),
        }
      : undefined,
  };

  return clonedLevel;
}

type ReplacementCandidate = {
  theme: string;
  themeCn: string;
  replacements: { from: string; to: string; noteCn?: string }[];
  clueRefinements?: { from: string; to: string; noteCn?: string }[];
};

type BatchGenerationFailure = {
  levelId: number;
  themeCn: string;
  message: string;
  sourceLevel: Level;
};

type BatchDiversityMode = "balanced" | "high" | "max";

function buildValueReplacementMapFromSolutions(source: Level, generated: Level) {
  const valueMap = new Map<string, string>();

  source.columns.forEach((column) => {
    source.rows.forEach((row) => {
      const sourceValue = source.solutions[column.id]?.[row.id];
      const generatedValue = generated.solutions[column.id]?.[row.id];
      if (sourceValue && generatedValue) {
        valueMap.set(sourceValue, generatedValue);
      }
    });
  });

  return valueMap;
}

function reconcileGeneratedLevelWithSource(source: Level, generated: Level): Level {
  const valueMap = buildValueReplacementMapFromSolutions(source, generated);
  const mapValue = (value: string) => valueMap.get(value) || value;

  const reconciledClues = source.clues.map((sourceClue, index) => {
    const generatedClue = generated.clues[index] || generated.clues.find((clue) => clue.id === sourceClue.id);
    return {
      ...sourceClue,
      text: generatedClue?.text || sourceClue.text,
      id: sourceClue.id,
      isInitial: sourceClue.isInitial,
      linkedCells: sourceClue.linkedCells.map((cell) => ({
        ...cell,
        value: generated.solutions[cell.colId]?.[cell.rowId] || mapValue(cell.value),
      })),
      clearCondition: {
        cells: sourceClue.clearCondition.cells.map((cell) => ({
          ...cell,
          value: generated.solutions[cell.colId]?.[cell.rowId] || mapValue(cell.value),
        })),
      },
    };
  });

  return {
    ...generated,
    difficulty: source.difficulty,
    clues: reconciledClues,
    initialRevealedCells: source.initialRevealedCells
      ? Object.fromEntries(
          Object.entries(source.initialRevealedCells).map(([colId, rowMap]) => [
            colId,
            Object.fromEntries(Object.entries(rowMap).map(([rowId, value]) => [rowId, mapValue(value)])),
          ])
        )
      : generated.initialRevealedCells,
    specialCells: source.specialCells
      ? {
          linkedGroups: source.specialCells.linkedGroups?.map((group) => ({
            ...group,
            cells: group.cells.map((cell) => ({ ...cell })),
          })),
          splitCells: source.specialCells.splitCells?.map((cell) => ({
            ...cell,
            answers: [mapValue(cell.answers[0]), mapValue(cell.answers[1])],
          })),
          lockedCells: source.specialCells.lockedCells?.map((cell) => ({ ...cell })),
        }
      : generated.specialCells,
  };
}

async function runWithConcurrency<TInput, TOutput>(
  items: TInput[],
  concurrency: number,
  worker: (item: TInput, index: number) => Promise<TOutput>
) {
  const results: TOutput[] = new Array(items.length);
  let nextIndex = 0;

  const runners = Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, async () => {
    while (true) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      if (currentIndex >= items.length) {
        break;
      }
      results[currentIndex] = await worker(items[currentIndex], currentIndex);
    }
  });

  await Promise.all(runners);
  return results;
}

async function runSettledWithConcurrency<TInput, TOutput>(
  items: TInput[],
  concurrency: number,
  worker: (item: TInput, index: number) => Promise<TOutput>,
  callbacks?: {
    onProgress?: (completed: number, total: number) => void;
    onSettled?: (result: { status: "fulfilled"; value: TOutput } | { status: "rejected"; reason: unknown }, index: number) => void;
    shouldPause?: () => boolean;
  }
) {
  const results: Array<{ status: "fulfilled"; value: TOutput } | { status: "rejected"; reason: unknown }> = new Array(items.length);
  let nextIndex = 0;
  let completed = 0;

  const runners = Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, async () => {
    while (true) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      if (currentIndex >= items.length) {
        break;
      }

      while (callbacks?.shouldPause?.()) {
        await new Promise((resolve) => setTimeout(resolve, 150));
      }

      try {
        const value = await worker(items[currentIndex], currentIndex);
        results[currentIndex] = { status: "fulfilled", value };
        callbacks?.onSettled?.(results[currentIndex], currentIndex);
      } catch (error) {
        results[currentIndex] = { status: "rejected", reason: error };
        callbacks?.onSettled?.(results[currentIndex], currentIndex);
      } finally {
        completed += 1;
        callbacks?.onProgress?.(completed, items.length);
      }
    }
  });

  await Promise.all(runners);
  return results;
}

function createSaveData(
  levels: Level[],
  selectedLevelId: number,
  displayLanguage: "zh" | "en",
  levelTranslations: Record<number, { zh?: Level; en?: Level }>,
  gridState: Record<string, Record<string, string>>,
  splitCellState: Record<string, [string, string]>
): AppSaveData {
  return {
    levels,
    selectedLevelId,
    displayLanguage,
    levelTranslations,
    gridState,
    splitCellState,
    savedAt: new Date().toISOString(),
  };
}

function isAppSaveData(value: unknown): value is AppSaveData {
  if (!value || typeof value !== "object") {
    return false;
  }

  const save = value as Record<string, unknown>;
  return Array.isArray(save.levels) &&
    typeof save.selectedLevelId === "number" &&
    (save.displayLanguage === "zh" || save.displayLanguage === "en") &&
    typeof save.levelTranslations === "object" &&
    typeof save.gridState === "object" &&
    typeof save.splitCellState === "object";
}

async function readResponseJson(response: Response) {
  const contentType = response.headers.get("content-type") || "";
  const text = await response.text();

  if (!contentType.includes("application/json")) {
    const preview = text.slice(0, 200).trim();
    throw new Error(
      `服务器返回了非 JSON 响应（content-type: ${contentType || "unknown"}）${preview ? `：${preview}` : "。"}`
    );
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new Error("服务器返回了无效的 JSON。");
  }
}

function normalizeHeader(header: string) {
  return header
    .toLowerCase()
    .replace(/[\s_\-()/\\]/g, "")
    .replace(/[：:]/g, "")
    .trim();
}

function pickCellValue(row: Record<string, any>, aliases: string[]) {
  const normalizedEntries = Object.entries(row).map(([key, value]) => [normalizeHeader(key), value] as const);
  for (const alias of aliases) {
    const match = normalizedEntries.find(([key]) => key === normalizeHeader(alias));
    if (match && match[1] !== undefined && match[1] !== null && String(match[1]).trim() !== "") {
      return String(match[1]).trim();
    }
  }
  return "";
}

function splitFlexibleList(value: string) {
  return value
    .split(/[|;；\n]/g)
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseMaybeJson<T>(value: string): T | null {
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

function parseColumns(value: string) {
  const parsed = parseMaybeJson<{ id: string; name: string }[]>(value);
  if (Array.isArray(parsed)) {
    return parsed.filter((item) => item && typeof item.id === "string" && typeof item.name === "string");
  }

  return splitFlexibleList(value).map((item, index) => {
    const [id, name] = item.includes("=") ? item.split("=") : item.includes(":") ? item.split(":") : [String.fromCharCode(65 + index), item];
    return { id: id.trim(), name: (name || item).trim() };
  });
}

function parseRows(value: string) {
  const parsed = parseMaybeJson<{ id: string; name: string }[]>(value);
  if (Array.isArray(parsed)) {
    return parsed.filter((item) => item && typeof item.id === "string" && typeof item.name === "string");
  }

  return splitFlexibleList(value).map((item, index) => {
    const [id, name] = item.includes("=") ? item.split("=") : item.includes(":") ? item.split(":") : [`row${index + 1}`, item];
    return { id: id.trim(), name: (name || item).trim() };
  });
}

function parseChoices(value: string, rows: { id: string; name: string }[]) {
  const parsed = parseMaybeJson<Record<string, string[]>>(value);
  if (parsed && typeof parsed === "object") {
    return parsed;
  }

  const result: Record<string, string[]> = {};
  splitFlexibleList(value).forEach((entry, index) => {
    const [key, choicesText] = entry.includes("=") ? entry.split("=") : entry.includes(":") ? entry.split(":") : [rows[index]?.id || `row${index + 1}`, entry];
    result[key.trim()] = splitFlexibleList(choicesText || entry);
  });
  return result;
}

function parseSolutions(value: string) {
  const parsed = parseMaybeJson<Record<string, Record<string, string>>>(value);
  if (parsed && typeof parsed === "object") {
    return parsed;
  }

  return {} as Record<string, Record<string, string>>;
}

function parseSolutionsFromSummary(value: string) {
  const result: Record<string, Record<string, string>> & {
    __columnNames?: Record<string, string>;
    __rowNames?: Record<string, string>;
  } = {} as any;
  result.__columnNames = {};
  result.__rowNames = {};
  const lines = parseNumberedLines(value);
  const rowNameToId = new Map<string, string>();

  lines.forEach((line, index) => {
    const [, body = line] = line.split(/\.\s*/, 2);
    const [columnNamePart, rest] = body.split(":");
    const columnName = (rest ? columnNamePart : body).trim();
    const columnId = String.fromCharCode(65 + index);
    const assignments = (rest || "")
      .split(/[;；]/g)
      .map((item) => item.trim())
      .filter(Boolean);

    result[columnId] = {};
    result.__columnNames![columnId] = columnName;
    assignments.forEach((assignment) => {
      const [rowName, cellValue] = assignment.split("=").map((item) => item.trim());
      if (!rowName || !cellValue) return;
      const rowKey = normalizeHeader(rowName);
      if (!rowNameToId.has(rowKey)) {
        const nextRowId = `row${rowNameToId.size + 1}`;
        rowNameToId.set(rowKey, nextRowId);
        result.__rowNames![nextRowId] = rowName;
      }
      const rowId = rowNameToId.get(rowKey)!;
      result[columnId][rowId] = cellValue;
    });

  });

  return result;
}

function parseLinkedGroups(value: string) {
  const parsed = parseMaybeJson<any[]>(value);
  if (!Array.isArray(parsed)) {
    return [];
  }

  return parsed
    .map((item, index) => {
      if (!item || typeof item !== "object") return null;
      const obj = item as Record<string, any>;
      const cells = Array.isArray(obj.cells)
        ? obj.cells
            .map((cell: any) => {
              if (!cell || typeof cell !== "object") return null;
              const colId = String(cell.colId || cell.col || cell.column || "").trim();
              const rowId = String(cell.rowId || cell.row || "").trim();
              return colId && rowId ? { colId, rowId } : null;
            })
            .filter(Boolean)
        : [];
      if (!cells.length) return null;
      return {
        id: String(obj.id || `group-${index + 1}`),
        color: String(obj.color || "indigo"),
        cells,
      };
    })
    .filter(Boolean) as NonNullable<Level["specialCells"]>["linkedGroups"];
}

function parseSplitCells(value: string) {
  const parsed = parseMaybeJson<any[]>(value);
  if (!Array.isArray(parsed)) {
    return [];
  }

  return parsed
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const obj = item as Record<string, any>;
      const colId = String(obj.colId || obj.col || obj.column || "").trim();
      const rowId = String(obj.rowId || obj.row || "").trim();
      const answers = Array.isArray(obj.answers)
        ? obj.answers.map((answer) => String(answer).trim()).filter(Boolean)
        : splitFlexibleList(String(obj.answers || obj.value || ""));
      if (!colId || !rowId || answers.length < 2) return null;
      return { colId, rowId, answers: [answers[0], answers[1]] as [string, string] };
    })
    .filter(Boolean) as NonNullable<Level["specialCells"]>["splitCells"];
}

function parseLockedCells(value: string) {
  const parsed = parseMaybeJson<any[]>(value);
  if (!Array.isArray(parsed)) {
    return [];
  }

  return parsed
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const obj = item as Record<string, any>;
      const colId = String(obj.colId || obj.col || obj.column || "").trim();
      const rowId = String(obj.rowId || obj.row || "").trim();
      const requiredFilledCount = Number(obj.requiredFilledCount || obj.required || obj.count || 0);
      if (!colId || !rowId || !Number.isFinite(requiredFilledCount) || requiredFilledCount <= 0) return null;
      return { colId, rowId, requiredFilledCount };
    })
    .filter(Boolean) as NonNullable<Level["specialCells"]>["lockedCells"];
}

function parseNumberedLines(value: string) {
  return value
    .split(/\n+/g)
    .map((line) => line.trim().replace(/^['"]|['"]$/g, ""))
    .filter(Boolean)
    .map((line) => line.replace(/^\d+[.)、\-\s]*/, "").trim())
    .filter(Boolean);
}

function parseLineClueIds(text: string) {
  const matches = text.match(/\[(.*?)\]|\((.*?)\)|线索\s*([\d,，\s]+)|clue[s]?\s*([\d,\s]+)/gi);
  const ids = new Set<number>();

  (matches || []).forEach((match) => {
    const raw = match.replace(/[^\d,]/g, "");
    raw.split(/[,，]/g).forEach((part) => {
      const id = Number(part.trim());
      if (Number.isFinite(id)) {
        ids.add(id);
      }
    });
  });

  return Array.from(ids);
}

function parseRowIdFromLabel(label: string, rows: { id: string; name: string }[]) {
  const normalized = label.trim();
  const exact = rows.find((row) => row.name === normalized || normalizeHeader(row.name) === normalizeHeader(normalized));
  return exact?.id || normalized.replace(/\s+/g, "").toLowerCase();
}

function parseCellRefText(text: string, rows: { id: string; name: string }[]) {
  const colMatch = text.match(/\b([A-Z]{1,3})\d*\b/);
  const colId = colMatch?.[1] || text.match(/\b([A-Z])\b/)?.[1] || "";
  const rowIndexMatch = text.match(/^[A-Z](\d+)/i);
  const rowLabel = rowIndexMatch
    ? rows[Number(rowIndexMatch[1]) - 1]?.name || ""
    : text.split("/")[1]?.split("=")[0]?.trim() || text.split(":")[1]?.split("/")[1]?.split("=")[0]?.trim() || "";
  const value = text.split("=").pop()?.replace(/->.*$/g, "").replace(/[”"]$/g, "").trim() || "";
  return {
    colId,
    rowId: rowLabel ? parseRowIdFromLabel(rowLabel, rows) : "",
    value,
  };
}

function sortColumnsById(columns: { id: string; name: string }[]) {
  return [...columns].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
}

function extractColumnSequenceParts(name: string) {
  const trimmed = name.trim();
  const match = trimmed.match(/^(.*?)(?:\s+|[-_/])([A-Z]|\d+)$/i);
  if (!match) {
    return null;
  }

  const base = match[1].trim().toLowerCase();
  const suffix = match[2].trim();
  return { base, suffix };
}

function compareColumnNamesForSequence(a: string, b: string) {
  const aParts = extractColumnSequenceParts(a);
  const bParts = extractColumnSequenceParts(b);

  if (!aParts || !bParts) {
    return 0;
  }

  if (aParts.base !== bParts.base) {
    return 0;
  }

  const aIsNumber = /^\d+$/.test(aParts.suffix);
  const bIsNumber = /^\d+$/.test(bParts.suffix);

  if (aIsNumber && bIsNumber) {
    return Number(aParts.suffix) - Number(bParts.suffix);
  }

  return aParts.suffix.localeCompare(bParts.suffix, undefined, { numeric: true, sensitivity: "base" });
}

function normalizeLevelColumnOrder(level: Level): Level {
  const sortedColumns = [...level.columns]
    .map((column, index) => ({ column, index }))
    .sort((a, b) => {
      const sequencedCompare = compareColumnNamesForSequence(a.column.name, b.column.name);
      if (sequencedCompare !== 0) {
        return sequencedCompare;
      }

      return a.index - b.index;
    })
    .map((item) => item.column);

  const hasOrderChanged = sortedColumns.some((column, index) => column.id !== level.columns[index]?.id);
  if (!hasOrderChanged) {
    return level;
  }

  const remappedColumns = sortedColumns.map((column, index) => ({
    ...column,
    id: String.fromCharCode(65 + index),
  }));

  const columnIdMap = new Map<string, string>();
  sortedColumns.forEach((column, index) => {
    columnIdMap.set(column.id, remappedColumns[index].id);
  });

  const remapColId = (colId: string) => columnIdMap.get(colId) || colId;

  const remappedSolutions = Object.fromEntries(
    sortedColumns.map((column, index) => {
      const nextColId = remappedColumns[index].id;
      return [nextColId, level.solutions[column.id] || {}];
    })
  );

  const remappedInitialRevealed = level.initialRevealedCells
    ? Object.fromEntries(
        Object.entries(level.initialRevealedCells).map(([colId, rowMap]) => [remapColId(colId), rowMap])
      )
    : undefined;

  return {
    ...level,
    columns: remappedColumns,
    solutions: remappedSolutions,
    initialRevealedCells: remappedInitialRevealed,
    clues: level.clues.map((clue) => ({
      ...clue,
      linkedCells: clue.linkedCells.map((cell) => ({ ...cell, colId: remapColId(cell.colId) })),
      clearCondition: {
        cells: clue.clearCondition.cells.map((cell) => ({ ...cell, colId: remapColId(cell.colId) })),
      },
    })),
    specialCells: level.specialCells
      ? {
          linkedGroups: level.specialCells.linkedGroups?.map((group) => ({
            ...group,
            cells: group.cells.map((cell) => ({ ...cell, colId: remapColId(cell.colId) })),
          })),
          splitCells: level.specialCells.splitCells?.map((cell) => ({ ...cell, colId: remapColId(cell.colId) })),
          lockedCells: level.specialCells.lockedCells?.map((cell) => ({ ...cell, colId: remapColId(cell.colId) })),
        }
      : undefined,
  };
}

function getColumnOrderNormalizationSummary(original: Level, normalized: Level) {
  const originalOrder = original.columns.map((column) => column.name).join(" -> ");
  const normalizedOrder = normalized.columns.map((column) => column.name).join(" -> ");

  if (originalOrder === normalizedOrder) {
    return null;
  }

  return `关卡 ${original.id} 横列已按自然顺序重排：${normalizedOrder}`;
}

function buildCellRef(colId: string, rowId: string) {
  const rowNumber = Number(rowId.replace("row", ""));
  return Number.isFinite(rowNumber) ? `${colId}${rowNumber}` : `${colId}_${rowId}`;
}

function getSplitCellStateKey(colId: string, rowId: string) {
  return `${colId}_${rowId}`;
}

function getCellFilledValues(
  level: Level | null,
  gridState: Record<string, Record<string, string>>,
  splitCellState: Record<string, [string, string]>,
  colId: string,
  rowId: string
) {
  if (!level) {
    return [] as string[];
  }

  const splitConfig = level.specialCells?.splitCells?.find((cell) => cell.colId === colId && cell.rowId === rowId);
  if (splitConfig) {
    return (splitCellState[getSplitCellStateKey(colId, rowId)] || ["", ""]).filter(Boolean);
  }

  const value = gridState[colId]?.[rowId];
  return value ? [value] : [];
}

function doesCellMatchValue(
  level: Level | null,
  gridState: Record<string, Record<string, string>>,
  splitCellState: Record<string, [string, string]>,
  colId: string,
  rowId: string,
  expectedValue: string
) {
  return getCellFilledValues(level, gridState, splitCellState, colId, rowId).includes(expectedValue);
}

function areClueCellsMatched(
  level: Level | null,
  gridState: Record<string, Record<string, string>>,
  splitCellState: Record<string, [string, string]>,
  cells: { colId: string; rowId: string; value: string }[],
  mode: "every" | "some"
) {
  if (!cells.length) {
    return false;
  }

  const matcher = (cell: { colId: string; rowId: string; value: string }) =>
    doesCellMatchValue(level, gridState, splitCellState, cell.colId, cell.rowId, cell.value);

  return mode === "every" ? cells.every(matcher) : cells.some(matcher);
}

function isSplitCellSolved(values: [string, string], answers: [string, string]) {
  const normalizedValues = values.filter(Boolean).sort();
  const normalizedAnswers = [...answers].filter(Boolean).sort();
  return normalizedValues.length === normalizedAnswers.length &&
    normalizedValues.every((value, index) => value === normalizedAnswers[index]);
}

function exportLevelToTemplateRow(level: Level) {
  const initialRevealedEntries = Object.entries(level.initialRevealedCells || {}).flatMap(([colId, rowMap]) =>
    Object.entries(rowMap).map(([rowId, value]) => ({ colId, rowId, value }))
  );

  const initialClues = level.clues.filter((clue) => clue.isInitial);

  const fullCluesText = level.clues
    .map((clue, index) => `${index + 1}. ${clue.text}`)
    .join("\n");

  const initialCluesText = initialClues
    .map((clue, index) => `${index + 1}. ${clue.text}`)
    .join("\n");

  const answerSummary = level.columns
    .map((column, index) => {
      const rowAssignments = level.rows.map((row) => {
        const splitCell = level.specialCells?.splitCells?.find((cell) => cell.colId === column.id && cell.rowId === row.id);
        return splitCell
          ? `${row.name}=${splitCell.answers[0]} / ${splitCell.answers[1]}`
          : `${row.name}=${level.solutions[column.id]?.[row.id] || ""}`;
      });
      return `${index + 1}. ${column.name}: ${rowAssignments.join("; ")}`;
    })
    .join("\n");

  const linkedGroupsText = Array.from(
    new Map(
      (level.specialCells?.linkedGroups || [])
        .flatMap((group) => {
          const cellsByRow = new Map<string, string[]>();
          group.cells.forEach((cell) => {
            const rowName = level.rows.find((row) => row.id === cell.rowId)?.name || cell.rowId;
            const colName = level.columns.find((column) => column.id === cell.colId)?.name || cell.colId;
            const existing = cellsByRow.get(rowName) || [];
            existing.push(colName);
            cellsByRow.set(rowName, existing);
          });
          return Array.from(cellsByRow.entries()).map(([rowName, colNames]) => [rowName, `${rowName}: ${colNames.join(" / ")}`] as const);
        })
    ).values()
  ).join("；");

  const splitCellsText = (level.specialCells?.splitCells || [])
    .map((cell) => {
      const colName = level.columns.find((column) => column.id === cell.colId)?.name || cell.colId;
      const rowName = level.rows.find((row) => row.id === cell.rowId)?.name || cell.rowId;
      return `${colName} / ${rowName} = ${cell.answers[0]} / ${cell.answers[1]}`;
    })
    .join("；");

  const lockedCellsText = (level.specialCells?.lockedCells || [])
    .map((cell) => {
      const colName = level.columns.find((column) => column.id === cell.colId)?.name || cell.colId;
      const rowName = level.rows.find((row) => row.id === cell.rowId)?.name || cell.rowId;
      return `${colName} / ${rowName} = 锁${cell.requiredFilledCount}次`;
    })
    .join("；");

  const clueRelationsText = level.columns
    .flatMap((column) =>
      level.rows.map((row) => {
        const splitCell = level.specialCells?.splitCells?.find((cell) => cell.colId === column.id && cell.rowId === row.id);
        const expectedValues = splitCell ? splitCell.answers : [level.solutions[column.id]?.[row.id] || ""];
        const relatedClueIds = level.clues
          .filter((clue) =>
            clue.linkedCells.some((cell) =>
              cell.colId === column.id &&
              cell.rowId === row.id &&
              expectedValues.includes(cell.value)
            )
          )
          .map((clue) => clue.id);
        const colName = column.name;
        const valueText = splitCell
          ? `${splitCell.answers[0]} / ${splitCell.answers[1]}`
          : expectedValues[0];
        return `${buildCellRef(column.id, row.id)}: ${colName} / ${row.name} = ${valueText} -> ${relatedClueIds.length ? `解锁线索[${relatedClueIds.join(", ")}]` : "未关联线索"}`;
      })
    )
    .map((text, index) => `${index + 1}. ${text}`)
    .join("\n");

  const clueDisappearText = level.clues
    .map((clue, index) => {
      const cells = clue.clearCondition.cells.map((cell) => {
        const colName = level.columns.find((column) => column.id === cell.colId)?.name || cell.colId;
        const rowName = level.rows.find((row) => row.id === cell.rowId)?.name || cell.rowId;
        return `${buildCellRef(cell.colId, cell.rowId)}: ${colName} / ${rowName} = ${cell.value}`;
      });
      return `${index + 1}. 线索${clue.id}: ${cells.join("；")}`;
    })
    .join("\n");

  const initialKnownCellsText = initialRevealedEntries
    .map((entry) => buildCellRef(entry.colId, entry.rowId))
    .join("；");

  const initialKnownAnswersText = initialRevealedEntries
    .map((entry) => {
      const colName = level.columns.find((column) => column.id === entry.colId)?.name || entry.colId;
      const rowName = level.rows.find((row) => row.id === entry.rowId)?.name || entry.rowId;
      return `${buildCellRef(entry.colId, entry.rowId)}: ${colName} / ${rowName} = ${entry.value}`;
    })
    .join("；");

  return [
    level.id,
    level.difficulty,
    level.themeCn,
    initialRevealedEntries.length,
    initialKnownCellsText,
    initialKnownAnswersText,
    initialClues.length,
    initialCluesText,
    level.clues.length,
    fullCluesText,
    answerSummary,
    linkedGroupsText,
    splitCellsText,
    lockedCellsText,
    clueRelationsText,
    clueDisappearText,
  ];
}

function sortLevelsById(levels: Level[]) {
  return [...levels].sort((a, b) => a.id - b.id);
}

function buildDisplayLevel(level: Level, language: "zh" | "en") {
  return level;
}

function inferLevelLanguage(level: Level): "zh" | "en" {
  const sample = [
    level.themeCn,
    level.columns[0]?.name || "",
    level.rows[0]?.name || "",
    level.clues[0]?.text || "",
  ].join(" ");

  return /[\u4e00-\u9fff]/.test(sample) ? "zh" : "en";
}

function getLevelsByDisplayRange(levels: Level[], startText: string, endText: string) {
  const start = Number(startText.trim());
  const end = Number(endText.trim());

  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    return { error: "请输入有效的范围序号" as const, levels: [] as Level[] };
  }

  const minIndex = Math.min(start, end);
  const maxIndex = Math.max(start, end);

  if (minIndex < 1) {
    return { error: "范围序号必须从 1 开始" as const, levels: [] as Level[] };
  }

  const pickedLevels = levels.slice(minIndex - 1, maxIndex);
  return { error: null as string | null, levels: pickedLevels };
}

function getBaseLevels(levels: Level[]) {
  return levels.filter((level) => level.sourceLevelId == null);
}

function getRangeSelectableLevels(levels: Level[]) {
  const baseLevels = getBaseLevels(levels);
  return baseLevels.length ? baseLevels : levels;
}

const DEFAULT_THEME_POOL = [
  "办公室",
  "博物馆",
  "校园",
  "超市",
  "医院",
  "图书馆",
  "游乐园",
  "农场",
  "咖啡馆",
  "酒店",
  "火车站",
  "海洋馆",
  "动物园",
  "影视片场",
  "剧院",
  "商场",
  "花店",
  "烘焙店",
  "实验室",
  "体育馆",
  "海岛度假村",
  "警局",
  "消防站",
  "邮局",
  "出版社",
  "美术馆",
  "珠宝店",
  "古堡",
  "温泉旅馆",
  "集市",
  "天文台",
  "潜水基地",
  "山间营地",
  "葡萄酒庄",
  "考古遗址",
  "音乐节后台",
  "机器人维修站",
  "太空站",
  "气象中心",
  "马戏团",
  "魔术剧场",
  "婚礼策划现场",
  "游艇码头",
  "电影后期工作室",
  "香水工坊",
  "钟表店",
  "植物园温室",
  "电竞馆",
  "滑雪度假村",
  "灯塔站",
  "观鸟保护区",
  "皮影戏班",
  "茶园",
  "航海学院",
  "无人机测试场",
  "冰淇淋工坊",
  "民宿街区",
  "漫画编辑部",
  "古董修复室",
  "甜品比赛现场",
];

function parseThemePoolText(value: string) {
  return value
    .split(/\n+/g)
    .map((item) => item.trim())
    .filter(Boolean);
}

function slugifyThemeName(value: string, fallbackIndex: number) {
  const ascii = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  return ascii || `theme_group_${fallbackIndex + 1}`;
}

function groupLevelsByTheme(levels: Level[]) {
  const orderedGroups: Array<{ key: string; theme: string; themeCn: string; levels: Level[] }> = [];
  const groupMap = new Map<string, { key: string; theme: string; themeCn: string; levels: Level[] }>();

  levels.forEach((level) => {
    const key = `${level.theme}__${level.themeCn}`;
    const existing = groupMap.get(key);
    if (existing) {
      existing.levels.push(level);
      return;
    }

    const nextGroup = {
      key,
      theme: level.theme,
      themeCn: level.themeCn,
      levels: [level],
    };
    groupMap.set(key, nextGroup);
    orderedGroups.push(nextGroup);
  });

  return orderedGroups;
}

function buildThemeAssignments(levels: Level[], customThemePoolText: string) {
  const groups = groupLevelsByTheme(levels);
  const customPool = parseThemePoolText(customThemePoolText);
  const mergedPool = [...customPool, ...DEFAULT_THEME_POOL.filter((theme) => !customPool.includes(theme))];

  return groups.map((group, index) => {
    const assignedThemeCn = mergedPool[index] || `新主题 ${index + 1}`;
    return {
      ...group,
      assignedThemeCn,
      assignedTheme: slugifyThemeName(assignedThemeCn, index),
    };
  });
}

function parseTextInitialRevealedCells(value: string, rows: { id: string; name: string }[]) {
  const result: Record<string, Record<string, string>> = {};
  parseNumberedLines(value).forEach((line) => {
    line.split(/[；;]/g).forEach((part) => {
      const [left, right] = part.split(/[=:]/).map((item) => item.trim());
      if (!left || !right) return;
      const cellRefMatch = left.match(/^([A-Z])(\d+)$/i);
      if (!cellRefMatch) return;
      const colId = cellRefMatch[1].toUpperCase();
      const rowId = rows[Number(cellRefMatch[2]) - 1]?.id;
      if (!rowId) return;
      result[colId] = result[colId] || {};
      result[colId][rowId] = right;
    });
  });
  return Object.keys(result).length ? result : undefined;
}

function parseLinkedGroupsFromTemplate(value: string, columns: { id: string; name: string }[], rows: { id: string; name: string }[]) {
  return parseNumberedLines(value)
    .flatMap((line, lineIndex) =>
      line.split(/[；;]/g).map((part, partIndex) => ({ part: part.trim(), index: lineIndex * 10 + partIndex }))
    )
    .map(({ part, index }) => {
      const [rowName, columnsText] = part.split(":").map((item) => item.trim());
      if (!rowName || !columnsText) return null;
      const row = rows.find((item) => item.name === rowName || normalizeHeader(item.name) === normalizeHeader(rowName));
      if (!row) return null;
      const cells = columnsText
        .split("/")
        .map((item) => item.trim())
        .filter(Boolean)
        .map((columnName) => columns.find((item) => item.name === columnName || normalizeHeader(item.name) === normalizeHeader(columnName)))
        .filter(Boolean)
        .map((column) => ({ colId: column!.id, rowId: row.id }));
      if (cells.length < 2) return null;
      return { id: `group-${index + 1}`, color: ["indigo", "emerald", "amber", "rose"][index % 4], cells };
    })
    .filter(Boolean) as NonNullable<Level["specialCells"]>["linkedGroups"];
}

function parseSplitCellsFromTemplate(value: string, columns: { id: string; name: string }[], rows: { id: string; name: string }[]) {
  return parseNumberedLines(value)
    .flatMap((line) => line.split(/[；;]/g).map((part) => part.trim()))
    .map((line) => {
      const parts = line.split("=");
      const left = parts.shift()?.trim() || "";
      const right = parts.join("=").trim();
      if (!left || !right) return null;
      const [columnName, rowName] = left.split("/").map((item) => item.trim());
      const answers = right.split("/").map((item) => item.trim()).filter(Boolean);
      const column = columns.find((item) => item.id === parseColumnIdFromLabel(columnName, columns) || item.name === columnName || normalizeHeader(item.name) === normalizeHeader(columnName));
      const row = rows.find((item) => item.name === rowName || normalizeHeader(item.name) === normalizeHeader(rowName));
      if (!column || !row || answers.length < 2) return null;
      return { colId: column.id, rowId: row.id, answers: [answers[0], answers[1]] as [string, string] };
    })
    .filter(Boolean) as NonNullable<Level["specialCells"]>["splitCells"];
}

function parseLockedCellsFromTemplate(value: string, columns: { id: string; name: string }[], rows: { id: string; name: string }[]) {
  return parseNumberedLines(value)
    .flatMap((line) => line.split(/[；;]/g).map((part) => part.trim()))
    .map((line) => {
      const parts = line.split("=");
      const left = parts.shift()?.trim() || "";
      const right = parts.join("=").trim();
      if (!left || !right) return null;
      const [columnName, rowName] = left.split("/").map((item) => item.trim());
      const requiredFilledCount = Number(right.match(/(\d+)/)?.[1] || 0);
      const column = columns.find((item) => item.id === parseColumnIdFromLabel(columnName, columns) || item.name === columnName || normalizeHeader(item.name) === normalizeHeader(columnName));
      const row = rows.find((item) => item.name === rowName || normalizeHeader(item.name) === normalizeHeader(rowName));
      if (!column || !row || !requiredFilledCount) return null;
      return { colId: column.id, rowId: row.id, requiredFilledCount };
    })
    .filter(Boolean) as NonNullable<Level["specialCells"]>["lockedCells"];
}

function parseCluesFromSummaries(fullText: string, initialText: string, initialCountText: string) {
  const fullLines = parseNumberedLines(fullText);
  const initialLines = new Set(parseNumberedLines(initialText));
  const initialCount = Number(initialCountText || 0);

  return fullLines.map((text, index) => {
    const clueNumber = index + 1;
    return {
      id: clueNumber,
      text,
      isInitial: initialLines.has(text) || (initialCount > 0 && clueNumber <= initialCount),
      linkedCells: [],
      clearCondition: { cells: [] },
    } as Clue;
  });
}

function mergeClueRelations(
  clues: Clue[],
  relationText: string,
  disappearanceText: string,
  rows: { id: string; name: string }[]
) {
  const byId = new Map<number, Clue>();
  clues.forEach((clue) => byId.set(clue.id, clue));

  parseNumberedLines(relationText).forEach((line) => {
    const [cellText, clueText] = line.split(/->|=>/g).map((item) => item.trim());
    if (!cellText || !clueText) return;

    const cell = parseCellRefText(cellText, rows);
    const clueIds = parseLineClueIds(clueText);
    clueIds.forEach((id) => {
      const clue = byId.get(id);
      if (!clue || !cell.colId || !cell.rowId || !cell.value) return;
      clue.linkedCells.push({ colId: cell.colId, rowId: cell.rowId, value: cell.value });
    });
  });

  parseNumberedLines(disappearanceText).forEach((line) => {
    const [clueText, cellText] = line.split(/->|=>|:|：/g).map((item) => item.trim());
    if (!clueText || !cellText) return;
    const clueIds = parseLineClueIds(clueText);
    const cell = parseCellRefText(cellText, rows);
    clueIds.forEach((id) => {
      const clue = byId.get(id);
      if (!clue || !cell.colId || !cell.rowId || !cell.value) return;
      clue.clearCondition.cells.push({ colId: cell.colId, rowId: cell.rowId, value: cell.value });
    });
  });

  return clues;
}

function buildColumnLookup(columns: { id: string; name: string }[]) {
  const lookup = new Map<string, string>();
  columns.forEach((column) => {
    lookup.set(normalizeHeader(column.id), column.id);
    lookup.set(normalizeHeader(column.name), column.id);
  });
  return lookup;
}

function parseColumnIdFromLabel(label: string, columns: { id: string; name: string }[]) {
  const lookup = buildColumnLookup(columns);
  return lookup.get(normalizeHeader(label.trim())) || label.trim();
}

function buildLevelFromRow(row: Record<string, any>, fallbackId: number): Level | null {
  const idText = pickCellValue(row, ["关卡id", "关卡ID", "id", "levelid", "level_id"]);
  const difficulty = (pickCellValue(row, ["难度", "difficulty"]) as Level["difficulty"]) || "Normal";
  const theme = pickCellValue(row, ["主题", "theme"]) || "Custom";
  const themeCn = pickCellValue(row, ["主题中文", "主题cn", "themecn", "theme_cn", "中文主题"]) || theme;
  const columnsText = pickCellValue(row, ["横列", "columns", "列", "实体"]);
  const rowsText = pickCellValue(row, ["纵列", "rows", "行", "属性"]);
  const choicesText = pickCellValue(row, ["选项", "choices"]);
  const solutionsText = pickCellValue(row, ["答案", "solutions", "答案汇总"]);
  const cluesText = pickCellValue(row, ["线索", "clues", "完整线索汇总"]);
  const initialCluesText = pickCellValue(row, ["初始显示线索汇总", "初始线索汇总"]);
  const initialClueCountText = pickCellValue(row, ["初始显示线索数", "初始线索数"]);
  const linkedGroupsText = pickCellValue(row, ["开局关联格", "关联格", "linkedgroups", "linkedGroups"]);
  const splitCellsText = pickCellValue(row, ["开局多个答案格", "多个答案格", "splitcells", "splitCells"]);
  const lockedCellsText = pickCellValue(row, ["开局上锁格", "上锁格", "lockedcells", "lockedCells"]);
  const initialRevealedText = pickCellValue(row, ["开局已知格子", "开局已知答案汇总", "initialrevealedcells", "initialRevealedCells"]);
  const clueRelationText = pickCellValue(row, ["答案格与解锁线索关系", "解锁线索关系"]);
  const clueDisappearText = pickCellValue(row, ["各线索消失条件", "线索消失条件"]);

  const derivedSolutions = solutionsText ? parseSolutionsFromSummary(solutionsText) : {};
  const firstSolutionKey = Object.keys(derivedSolutions).find((key) => !key.startsWith("__"));
  const rows = rowsText
    ? parseRows(rowsText)
    : Object.keys((firstSolutionKey && derivedSolutions[firstSolutionKey]) || {})
        .filter((key) => !key.startsWith("__"))
        .map((rowId) => ({ id: rowId, name: derivedSolutions.__rowNames?.[rowId] || rowId }));
  const columns = sortColumnsById(columnsText
    ? parseColumns(columnsText)
    : Object.keys(derivedSolutions)
        .filter((key) => !key.startsWith("__"))
        .map((columnId) => ({
          id: columnId,
          name: derivedSolutions.__columnNames?.[columnId] || columnId,
        })));
  if (!columns.length || !rows.length) {
    return null;
  }

  const normalizedSolutions: Record<string, Record<string, string>> = {};
  columns.forEach((column, columnIndex) => {
    const source = derivedSolutions[column.id] || derivedSolutions[String.fromCharCode(65 + columnIndex)] || {};
    normalizedSolutions[column.id] = {};
    rows.forEach((row, rowIndex) => {
      normalizedSolutions[column.id][row.id] = source[row.id] || source[`row${rowIndex + 1}`] || "";
    });
  });

  const normalizedChoices = choicesText
    ? parseChoices(choicesText, rows)
    : rows.reduce((acc, row) => {
        acc[row.id] = Array.from(
          new Set(columns.map((column) => normalizedSolutions[column.id]?.[row.id]).filter(Boolean))
        );
        return acc;
      }, {} as Record<string, string[]>);

  const parsedInitialRevealed = initialRevealedText
    ? parseMaybeJson<Record<string, Record<string, string>>>(initialRevealedText) || parseTextInitialRevealedCells(initialRevealedText, rows)
    : null;

  const clues = mergeClueRelations(
    parseCluesFromSummaries(cluesText, initialCluesText, initialClueCountText),
    clueRelationText,
    clueDisappearText,
    rows
  );

  return {
    id: Number(idText) || fallbackId,
    difficulty,
    theme,
    themeCn,
    columns,
    rows,
    choices: normalizedChoices,
    solutions: normalizedSolutions,
    clues,
    initialRevealedCells: parsedInitialRevealed || undefined,
    specialCells: {
      linkedGroups: linkedGroupsText ? (parseLinkedGroups(linkedGroupsText).length ? parseLinkedGroups(linkedGroupsText) : parseLinkedGroupsFromTemplate(linkedGroupsText, columns, rows)) : [],
      splitCells: splitCellsText ? (parseSplitCells(splitCellsText).length ? parseSplitCells(splitCellsText) : parseSplitCellsFromTemplate(splitCellsText, columns, rows)) : [],
      lockedCells: lockedCellsText ? (parseLockedCells(lockedCellsText).length ? parseLockedCells(lockedCellsText) : parseLockedCellsFromTemplate(lockedCellsText, columns, rows)) : [],
    },
  };
}

function isLevelImportPayload(data: unknown): data is Omit<Level, "id"> {
  if (!data || typeof data !== "object") {
    return false;
  }

  const payload = data as Record<string, unknown>;
  return (
    typeof payload.difficulty === "string" &&
    typeof payload.theme === "string" &&
    typeof payload.themeCn === "string" &&
    Array.isArray(payload.columns) &&
    Array.isArray(payload.rows) &&
    !!payload.choices &&
    typeof payload.choices === "object" &&
    !!payload.solutions &&
    typeof payload.solutions === "object" &&
    Array.isArray(payload.clues)
  );
}

export default function App() {
  const runtimePort = typeof window === "undefined"
    ? "3010"
    : window.location.port || (window.location.protocol === "https:" ? "443" : "80");
  const [apiConfig, setApiConfig] = useState<RuntimeApiConfig>(() => loadRuntimeApiConfig());
  const [connectionTesting, setConnectionTesting] = useState<boolean>(false);
  const [translationLoading, setTranslationLoading] = useState<boolean>(false);
  const [connectionStatus, setConnectionStatus] = useState<{
    kind: "idle" | "success" | "error";
    message: string;
  }>({ kind: "idle", message: "尚未检测连接。" });
  const [showApiWorkspace, setShowApiWorkspace] = useState<boolean>(false);
  const [levels, setLevels] = useState<Level[]>(initialLevels);
  const [selectedLevelId, setSelectedLevelId] = useState<number>(initialLevels[0]?.id || 0);
  const [displayLanguage, setDisplayLanguage] = useState<"zh" | "en">("zh");
  const [levelTranslations, setLevelTranslations] = useState<Record<number, { zh?: Level; en?: Level }>>({});
  const [splitCellState, setSplitCellState] = useState<Record<string, [string, string]>>({});
  const [saveStatus, setSaveStatus] = useState<string>("尚未存档");
  const [themeSummaries, setThemeSummaries] = useState<ThemeSummary[]>([]);
  const [selectedImportFileName, setSelectedImportFileName] = useState<string>("");
  const [levelJumpInput, setLevelJumpInput] = useState<string>("");
  const [showReplacementWorkspace, setShowReplacementWorkspace] = useState<boolean>(false);
  const [batchThemePoolText, setBatchThemePoolText] = useState<string>("");
  const [batchDiversityMode, setBatchDiversityMode] = useState<BatchDiversityMode>("high");
  const [batchRangeStart, setBatchRangeStart] = useState<string>("");
  const [batchRangeEnd, setBatchRangeEnd] = useState<string>("");
  const [validationRangeStart, setValidationRangeStart] = useState<string>("");
  const [validationRangeEnd, setValidationRangeEnd] = useState<string>("");
  const [batchConcurrency, setBatchConcurrency] = useState<string>("8");
  const [replacementGenerating, setReplacementGenerating] = useState<boolean>(false);
  const [showValidationWorkspace, setShowValidationWorkspace] = useState<boolean>(false);
  const [validationReports, setValidationReports] = useState<LevelValidationReport[]>([]);
  const [batchGenerationFailures, setBatchGenerationFailures] = useState<BatchGenerationFailure[]>([]);
  const [batchGenerationError, setBatchGenerationError] = useState<string>("");
  const [batchGenerationProgress, setBatchGenerationProgress] = useState<{ completed: number; total: number }>({ completed: 0, total: 0 });
  const [batchGenerationSuccessCount, setBatchGenerationSuccessCount] = useState<number>(0);
  const [batchGenerationFailureCount, setBatchGenerationFailureCount] = useState<number>(0);
  const [batchGenerationPaused, setBatchGenerationPaused] = useState<boolean>(false);
  
  // Game Play State
  // Map of columnId -> rowId -> selectedValue
  const [gridState, setGridState] = useState<Record<string, Record<string, string>>>({});

  // Show solver panel
  const [showSolution, setShowSolution] = useState<boolean>(false);

  // Raw TSV Importer State
  const [importerText, setImporterText] = useState<string>(
`关卡id\t难度\t主题\t开局已知格数\t开局已知格子\t开局已知答案汇总\t线索数量\t答案汇总
3\tNormal\tRestaurant\t1\tD/row2=Green Tea\tD餐的饮料是绿茶\t5\t"A: Food=Beef Burger; Beverage=Cola; Price=25元
B: Food=Pizza; Beverage=Coffee; Price=20元
C: Food=Veg Salad; Beverage=Orange Juice; Price=15元
D: Food=Fried Chicken; Beverage=Green Tea; Price=30元"
线索1: C餐的食物不含蔬菜 -> (食物=蔬菜沙拉不属于C) (食物 = 蔬菜沙拉 = B或D...)
线索2: B餐便宜但不是最便宜的 (价格15元最便宜，B餐是20元)
线索3: D餐的饮料是绿茶
线索4: 披萨(Pizza)的价格是20元
线索5: 价格为30元的餐点搭配的是炸鸡排`);
  const [importLoading, setImportLoading] = useState<boolean>(false);
  const [importError, setImportError] = useState<string | null>(null);

  const selectedLevel = levels.find(l => l.id === selectedLevelId) || levels[0] || null;
  const translatedSelectedLevel = selectedLevel ? levelTranslations[selectedLevel.id]?.[displayLanguage] : null;
  const activeLevel = translatedSelectedLevel || selectedLevel ? buildDisplayLevel((translatedSelectedLevel || selectedLevel) as Level, displayLanguage) : null;
  const activeDisplayLanguage = activeLevel ? inferLevelLanguage(activeLevel) : displayLanguage;
  const rangeSelectableLevels = getRangeSelectableLevels(levels);

  // Initialize/Reset grid and OX board whenever level changes
  useEffect(() => {
    if (selectedLevel) {
      resetLevelState(selectedLevel);
    } else {
      setGridState({});
      setSplitCellState({});
      setShowSolution(false);
    }
  }, [selectedLevelId]);

  useEffect(() => {
    const workers = levels.map((level) =>
      Promise.resolve().then(() => ({ key: `${level.theme}__${level.themeCn}`, level }))
    );

    Promise.all(workers).then(() => {
      setThemeSummaries(analyzeThemeLevels(levels));
    });
  }, [levels]);

  useEffect(() => {
    const savedRaw = safeGetStorageItem(STORAGE_KEYS.saveData);
    if (!savedRaw) {
      return;
    }

    try {
      const parsed = JSON.parse(savedRaw);
      if (!isAppSaveData(parsed)) {
        return;
      }

      setLevels(sortLevelsById(parsed.levels));
      setSelectedLevelId(parsed.selectedLevelId || parsed.levels[0]?.id || 0);
      setDisplayLanguage(parsed.displayLanguage || "zh");
      setLevelTranslations(parsed.levelTranslations || {});
      setGridState(parsed.gridState || {});
      setSplitCellState(parsed.splitCellState || {});
      setSaveStatus(`已自动恢复存档：${new Date(parsed.savedAt).toLocaleString()}`);
    } catch (error) {
      console.error("Failed to restore save data", error);
    }
  }, []);

  useEffect(() => {
    if (!selectedLevel || displayLanguage === "zh") {
      return;
    }

    if (levelTranslations[selectedLevel.id]?.[displayLanguage]) {
      return;
    }

    let cancelled = false;

    const syncTranslate = async () => {
      try {
        const response = await fetch("/api/translate-level", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            runtimeConfig: apiConfig,
            levelData: selectedLevel,
            targetLanguage: displayLanguage,
          }),
        });

        const data = await readResponseJson(response);
        if (!response.ok || cancelled) {
          return;
        }

        setLevelTranslations((prev) => ({
          ...prev,
          [selectedLevel.id]: {
            ...prev[selectedLevel.id],
            [displayLanguage]: data as Level,
          },
        }));
      } catch (error) {
        if (!cancelled) {
          console.error("Failed to sync translated level view", error);
        }
      }
    };

    void syncTranslate();

    return () => {
      cancelled = true;
    };
  }, [selectedLevel?.id, displayLanguage]);

  const resetLevelState = (level: Level) => {
    const initialState: Record<string, Record<string, string>> = {};
    const initialSplitState: Record<string, [string, string]> = {};
    // Setup initial revealed cells if any
    level.columns.forEach(col => {
      initialState[col.id] = {};
      level.rows.forEach(row => {
        initialState[col.id][row.id] = "";
      });
    });

    if (level.initialRevealedCells) {
      Object.keys(level.initialRevealedCells).forEach(colId => {
        if (initialState[colId]) {
          Object.keys(level.initialRevealedCells![colId]).forEach(rowId => {
            initialState[colId][rowId] = level.initialRevealedCells![colId][rowId];
          });
        }
      });
    }

    level.specialCells?.splitCells?.forEach((splitCell) => {
      initialSplitState[getSplitCellStateKey(splitCell.colId, splitCell.rowId)] = ["", ""];
    });

    setGridState(initialState);
    setSplitCellState(initialSplitState);
    setShowSolution(false);
  };


  // Change single cell value
  const handleCellChange = (colId: string, rowId: string, val: string) => {
    const linkedGroup = activeLevel?.specialCells?.linkedGroups?.find((group) =>
      group.cells.some((cell) => cell.colId === colId && cell.rowId === rowId)
    );

    if (linkedGroup) {
      setGridState((prev) => {
        const copy = { ...prev };
        linkedGroup.cells.forEach((cell) => {
          if (!copy[cell.colId]) {
            copy[cell.colId] = {};
          }
          copy[cell.colId] = { ...copy[cell.colId], [cell.rowId]: val };
        });
        return copy;
      });
      return;
    }

    setGridState(prev => {
      const copy = { ...prev };
      if (!copy[colId]) copy[colId] = {};
      copy[colId] = { ...copy[colId], [rowId]: val };
      return copy;
    });
  };

  const handleSplitCellChange = (colId: string, rowId: string, index: 0 | 1, value: string) => {
    const key = getSplitCellStateKey(colId, rowId);
    setSplitCellState((prev) => {
      const current = prev[key] || ["", ""];
      const next: [string, string] = [...current] as [string, string];
      const siblingIndex: 0 | 1 = index === 0 ? 1 : 0;
      if (value && current[siblingIndex] === value) {
        next[siblingIndex] = "";
      }
      next[index] = value;
      return { ...prev, [key]: next };
    });
  };

  const getLockedRequirement = (colId: string, rowId: string) => {
    return activeLevel?.specialCells?.lockedCells?.find((cell) => cell.colId === colId && cell.rowId === rowId);
  };

  const getFilledCellCount = () => {
    let count = 0;
    Object.values(gridState).forEach((rowMap) => {
      Object.values(rowMap).forEach((value) => {
        if (value) {
          count += 1;
        }
      });
    });

    (Object.values(splitCellState) as [string, string][]).forEach((values) => {
      values.forEach((value) => {
        if (value) {
          count += 1;
        }
      });
    });

    return count;
  };

  const isLockedCellUnlocked = (colId: string, rowId: string) => {
    const locked = getLockedRequirement(colId, rowId);
    if (!locked) {
      return true;
    }

    return getFilledCellCount() >= locked.requiredFilledCount;
  };

  const getLinkedGroupStyle = (colId: string, rowId: string) => {
    const group = activeLevel?.specialCells?.linkedGroups?.find((item) =>
      item.cells.some((cell) => cell.colId === colId && cell.rowId === rowId)
    );

    if (!group) {
      return "";
    }

    return LINK_GROUP_BORDER_STYLES[group.color] || LINK_GROUP_BORDER_STYLES.indigo;
  };

  const getSplitCellConfig = (colId: string, rowId: string) => {
    return activeLevel?.specialCells?.splitCells?.find((cell) => cell.colId === colId && cell.rowId === rowId);
  };

  const getAvailableOptionsForCell = (colId: string, rowId: string) => {
    if (!activeLevel) {
      return [] as string[];
    }

    const usedValues = new Set<string>();
    Object.entries(gridState).forEach(([otherColId, rowMap]) => {
      if (otherColId !== colId) {
        const used = rowMap[rowId];
        if (used) {
          usedValues.add(used);
        }
      }
    });

    Object.entries(splitCellState).forEach(([key, values]) => {
      const [splitColId, splitRowId] = key.split("_");
      if (splitColId !== colId && splitRowId === rowId) {
        (values as [string, string]).forEach((value) => {
          if (value) {
            usedValues.add(value);
          }
        });
      }
    });

    return (activeLevel.choices[rowId] || []).filter((option) => !usedValues.has(option));
  };

  const getAvailableOptionsForSplitSlot = (colId: string, rowId: string, index: 0 | 1) => {
    const baseOptions = getAvailableOptionsForCell(colId, rowId);
    const currentValues = splitCellState[getSplitCellStateKey(colId, rowId)] || ["", ""];
    const siblingValue = currentValues[index === 0 ? 1 : 0];
    const currentValue = currentValues[index];

    return baseOptions.filter((option) => option !== siblingValue || option === currentValue);
  };

  // Check unique validation in the current row
  const hasRowConflict = (colId: string, rowId: string, val: string) => {
    if (!val) return false;
    let conflict = false;
    Object.keys(gridState).forEach(cId => {
      if (cId !== colId && gridState[cId][rowId] === val) {
        conflict = true;
      }
    });
    return conflict;
  };

  // Get clue status
  const getClueStatus = (clue: Clue) => {
    const isUnlocked = clue.isInitial || !clue.linkedCells.length || areClueCellsMatched(
      activeLevel,
      gridState,
      splitCellState,
      clue.linkedCells,
      "every"
    );

    if (!isUnlocked) {
      return "locked";
    }

    if (!clue.clearCondition.cells.length) {
      return "active";
    }

    const isSatisfied = areClueCellsMatched(
      activeLevel,
      gridState,
      splitCellState,
      clue.clearCondition.cells,
      "every"
    );

    if (isSatisfied) {
      return "satisfied";
    }

    return "active";
  };

  // Run auto solver step-by-step
  const triggerAutoSolve = () => {
    if (!activeLevel) {
      return;
    }
    const solutionState: Record<string, Record<string, string>> = {};
    activeLevel.columns.forEach(col => {
      solutionState[col.id] = { ...activeLevel.solutions[col.id] };
    });
    setGridState(solutionState);
  };

  const handleLevelJump = () => {
    const nextId = Number(levelJumpInput.trim());
    if (!Number.isFinite(nextId)) {
      setSaveStatus("请输入有效的关卡号");
      return;
    }

    const matched = levels.find((level) => level.id === nextId);
    if (!matched) {
      setSaveStatus(`未找到关卡 ${nextId}`);
      return;
    }

    setSelectedLevelId(matched.id);
    setSaveStatus(`已跳转到关卡 ${matched.id}`);
  };

  const handleGenerateBatchReplacementLevels = async (overrideTargetLevels?: Level[]) => {
    setBatchGenerationError("");
    setBatchGenerationFailures([]);
    setBatchGenerationProgress({ completed: 0, total: 0 });
    setBatchGenerationSuccessCount(0);
    setBatchGenerationFailureCount(0);

    const rangeResult = batchRangePreview;
    if (!overrideTargetLevels && rangeResult.error) {
      setBatchGenerationError(rangeResult.error);
      setSaveStatus(rangeResult.error);
      return;
    }

    const targetLevels = Array.isArray(overrideTargetLevels) ? overrideTargetLevels : rangeResult.levels;

    if (!targetLevels.length) {
      const message = `范围 ${batchRangeStart}-${batchRangeEnd} 内没有可处理的关卡`;
      setBatchGenerationError(message);
      setSaveStatus(message);
      return;
    }

    setSaveStatus(`当前将处理 ${targetLevels.length} 个关卡`);

    const themeAssignments = buildThemeAssignments(targetLevels, batchThemePoolText);
    if (!themeAssignments.length) {
      const message = "当前范围内没有可分组的原主题";
      setBatchGenerationError(message);
      setSaveStatus(message);
      return;
    }

    const concurrency = Math.max(1, Math.min(200, Number(batchConcurrency.trim()) || 1));

    setReplacementGenerating(true);
    setBatchGenerationPaused(false);
    setBatchGenerationProgress({ completed: 0, total: targetLevels.length });
    try {
      const assignmentByLevelId = new Map<number, { assignedTheme: string; assignedThemeCn: string }>();
      themeAssignments.forEach((assignment) => {
        assignment.levels.forEach((level) => {
          assignmentByLevelId.set(level.id, {
            assignedTheme: assignment.assignedTheme,
            assignedThemeCn: assignment.assignedThemeCn,
          });
        });
      });

      const generatedLevelsBuffer: Level[] = [];
      const nextIdRef = { value: Math.max(0, ...levels.map((level) => level.id)) + 1 };

      const settledResults = await runSettledWithConcurrency<Level, Level>(targetLevels, concurrency, async (targetLevel: Level) => {
        const assignment = assignmentByLevelId.get(targetLevel.id);
        if (!assignment) {
          throw new Error(`关卡 ${targetLevel.id} 未匹配到新主题分组。`);
        }

        const response = await fetch("/api/generate-batch-replacements", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            runtimeConfig: apiConfig,
            allLevels: levels,
            targetLevels: [targetLevel],
            requestedTheme: assignment.assignedTheme,
            requestedThemeCn: assignment.assignedThemeCn,
            diversityMode: batchDiversityMode,
          }),
        });

        const data = await readResponseJson(response);
        if (!response.ok) {
          throw new Error(data.message || data.error || `关卡 ${targetLevel.id} 主题重建失败。`);
        }

        if (!Array.isArray(data.levels) || !data.levels.length) {
          throw new Error(`关卡 ${targetLevel.id} 未返回有效重建结果。`);
        }

        return normalizeLevelColumnOrder(reconcileGeneratedLevelWithSource(targetLevel, data.levels[0] as Level));
      }, {
        shouldPause: () => batchGenerationPaused,
        onProgress: (completed, total) => {
          setBatchGenerationProgress({ completed, total });
        },
        onSettled: (result, index) => {
          const sourceLevel = targetLevels[index];
          if (result.status === "fulfilled") {
            const normalizedLevel = normalizeLevelColumnOrder({
              ...result.value,
              id: nextIdRef.value++,
              sourceLevelId: sourceLevel?.id,
            });
            generatedLevelsBuffer.push(normalizedLevel);
            setBatchGenerationSuccessCount((prev) => prev + 1);
            setLevels((prev) => sortLevelsById([...prev, normalizedLevel]));
          } else {
            setBatchGenerationFailureCount((prev) => prev + 1);
            setBatchGenerationFailures((prev) => [
              ...prev,
              {
                levelId: sourceLevel.id,
                themeCn: sourceLevel.themeCn,
                message: result.reason instanceof Error ? result.reason.message : String(result.reason || "未知错误"),
                sourceLevel,
              },
            ]);
          }
        },
      });

      const generatedLevels = generatedLevelsBuffer;

      const failures = settledResults
        .map((result, index) => ({ result, sourceLevel: targetLevels[index] }))
        .filter((item): item is { result: { status: "rejected"; reason: unknown }; sourceLevel: Level } => item.result.status === "rejected")
        .map(({ result, sourceLevel }) => ({
          levelId: sourceLevel.id,
          themeCn: sourceLevel.themeCn,
          message: result.reason instanceof Error ? result.reason.message : String(result.reason || "未知错误"),
          sourceLevel,
        }));

      if (!generatedLevels.length) {
        throw new Error(`批量主题重建全部失败，共 ${failures.length} 关失败。`);
      }

      const normalizationMessages: string[] = [];
      const normalizedLevels = generatedLevels.map((nextLevel: Level) => {
        const sourceLevel = targetLevels.find((level) => level.id === nextLevel.sourceLevelId);
        const summary = sourceLevel ? getColumnOrderNormalizationSummary(sourceLevel, nextLevel) : null;
        if (summary) {
          normalizationMessages.push(summary);
        }
        return nextLevel;
      });

      const nextReports = validateLevels(normalizedLevels);
      const generatedIds = new Set(normalizedLevels.map((level) => level.id));
      const generatedReports = nextReports.filter((report) => generatedIds.has(report.levelId));
      const generatedErrorCount = generatedReports.filter((report) => report.status === "error").length;
      const generatedWarningCount = generatedReports.filter((report) => report.status === "warning").length;

      setSelectedLevelId(normalizedLevels[0].id);
      setValidationReports(generatedReports);
      setShowValidationWorkspace(true);
      setShowReplacementWorkspace(true);

      if (!generatedErrorCount && !generatedWarningCount && !failures.length) {
        setSaveStatus(`已批量生成 ${normalizedLevels.length} 个主题重建关卡，自动检测全部通过${normalizationMessages.length ? `；${normalizationMessages[0]}` : ""}`);
      } else if (!generatedErrorCount && !generatedWarningCount && failures.length) {
        setSaveStatus(`已成功生成 ${normalizedLevels.length} 关，失败 ${failures.length} 关；自动检测通过${normalizationMessages.length ? `；${normalizationMessages[0]}` : ""}`);
      } else {
        setSaveStatus(`已成功生成 ${normalizedLevels.length} 关，失败 ${failures.length} 关；自动检测发现 ${generatedErrorCount} 个错误、${generatedWarningCount} 个警告${normalizationMessages.length ? `；${normalizationMessages[0]}` : ""}`);
      }
    } catch (error: any) {
      console.error(error);
      const message = error?.message || "批量主题重建失败";
      setBatchGenerationError(message);
      setSaveStatus(message);
    } finally {
      setReplacementGenerating(false);
    }
  };

  const handleRunLevelValidation = () => {
    const targetLevels = validationRangeStart.trim() && validationRangeEnd.trim()
      ? getLevelsByDisplayRange(rangeSelectableLevels, validationRangeStart, validationRangeEnd).levels
      : rangeSelectableLevels;

    const reports = validateLevels(targetLevels);
    setValidationReports(reports);

    const errorCount = reports.filter((report) => report.status === "error").length;
    const warningCount = reports.filter((report) => report.status === "warning").length;

    if (!reports.length) {
      setSaveStatus("当前没有可检测的关卡");
      return;
    }

    if (!errorCount && !warningCount) {
      setSaveStatus(`检测完成：${reports.length} 关全部通过`);
      return;
    }

    setSaveStatus(`检测完成：${errorCount} 关错误，${warningCount} 关警告`);
  };

  const handleRetryFailedBatchLevels = async () => {
    if (!batchGenerationFailures.length) {
      setSaveStatus("当前没有失败关卡需要重试");
      return;
    }

    const originalLevels = batchGenerationFailures.map((item) => item.sourceLevel);

    if (!originalLevels.length) {
      setSaveStatus("失败关卡原始数据已不存在，无法重试");
      return;
    }

    await handleGenerateBatchReplacementLevels(originalLevels);
  };

  const handleToggleDisplayLanguage = async () => {
    if (!selectedLevel) {
      return;
    }

    const nextLanguage: "zh" | "en" = activeDisplayLanguage === "zh" ? "en" : "zh";
    const cached = levelTranslations[selectedLevel.id]?.[nextLanguage];
    if (cached) {
      setDisplayLanguage(nextLanguage);
      return;
    }

    setTranslationLoading(true);
    try {
      const response = await fetch("/api/translate-level", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          runtimeConfig: apiConfig,
          levelData: selectedLevel,
          targetLanguage: nextLanguage,
        }),
      });

      const data = await readResponseJson(response);
      if (!response.ok) {
        throw new Error(data.message || data.error || "关卡翻译失败");
      }

      setLevelTranslations((prev) => ({
        ...prev,
        [selectedLevel.id]: {
          ...prev[selectedLevel.id],
          [nextLanguage]: data as Level,
        },
      }));
      setDisplayLanguage(nextLanguage);
    } catch (error: any) {
      console.error(error);
      setSaveStatus(error?.message || "关卡翻译失败");
    } finally {
      setTranslationLoading(false);
    }
  };

  const handleExportGeneratedLevelsExcel = () => {
    const generatedLevels = levels.filter((level) => level.sourceLevelId != null);
    if (!generatedLevels.length) {
      setSaveStatus("当前没有生成关卡可导出");
      return;
    }

    const workbook = XLSX.utils.book_new();
    const rows = [
      ["关卡id", "难度", "主题", "开局已知格数", "开局已知格子", "开局已知答案汇总", "初始显示线索数", "初始显示线索汇总", "线索数量", "完整线索汇总", "答案汇总", "开局关联格", "开局多个答案格", "开局上锁格", "答案格与解锁线索关系", "各线索消失条件"],
      ...generatedLevels.map((level) => exportLevelToTemplateRow(level)),
    ];

    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), "generated_levels_template");
    XLSX.writeFile(workbook, "generated-levels-with-source.xlsx");
  };

  // Post raw TSV text to server config parser
  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importerText.trim()) return;
    try {
      const maybeLevels = parseMaybeJson<Level[]>(importerText);
      const importedLevels = Array.isArray(maybeLevels) && maybeLevels.length
        ? maybeLevels
        : parseNumberedLines(importerText).length
          ? []
          : [];

      if (!importedLevels.length) {
        setImportError("当前文本没有识别出可导入的关卡。Excel 批量导入请直接使用文件选择按钮。");
        return;
      }

      const nextId = Math.max(0, ...levels.map((level) => level.id)) + 1;
      const normalizedLevels = importedLevels.map((level, index) => ({
        ...level,
        id: nextId + index,
      }));

      setLevels((prev) => sortLevelsById([...prev, ...normalizedLevels]));
      setSelectedLevelId(normalizedLevels[0].id);
      setSaveStatus(`已导入 ${normalizedLevels.length} 个关卡`);
    } catch (err: any) {
      console.error(err);
      setImportError(err.message || "解析过程出错，请检查输入格式。");
    } finally {
      setImportLoading(false);
    }
  };

  const handleConnectionTest = async () => {
    setConnectionTesting(true);
    setConnectionStatus({ kind: "idle", message: "正在检测连接与模型可用性..." });

    try {
      const response = await fetch("/api/test-connection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ runtimeConfig: apiConfig }),
      });

      const data = await readResponseJson(response);
      if (!response.ok) {
        throw new Error(data.message || data.error || "连接检测失败。");
      }

      setConnectionStatus({
        kind: "success",
        message: data.message || "连接成功，当前配置可正常调用模型。",
      });
    } catch (err: any) {
      setConnectionStatus({
        kind: "error",
        message: err.message || "连接检测失败，请检查 API Key、Base URL、Path 与模型名称。",
      });
    } finally {
      setConnectionTesting(false);
    }
  };

  const handleExcelImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array" });
      const parsedLevels: Level[] = [];
      const nextLevelIdStart = Math.max(0, ...levels.map((level) => level.id)) + 1;
      let nextLevelId = nextLevelIdStart;

      const normalizationMessages: string[] = [];
      workbook.SheetNames.forEach((sheetName) => {
        const sheet = workbook.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, {
          defval: "",
          blankrows: false,
        });

        rows.forEach((row, index) => {
          const level = buildLevelFromRow(row, nextLevelId);
          if (level) {
            const normalizedLevel = normalizeLevelColumnOrder(level);
            const summary = getColumnOrderNormalizationSummary(level, normalizedLevel);
            if (summary) {
              normalizationMessages.push(summary);
            }
            parsedLevels.push(normalizedLevel);
            nextLevelId += 1;
          } else if (index === 0 && !Object.keys(row).length) {
            return;
          }
        });
      });

      if (!parsedLevels.length) {
        setImportError("未能从 Excel 中识别出任何关卡，请检查表头是否包含关卡字段。");
        return;
      }

      setImporterText(parsedLevels.map((level) => JSON.stringify(level)).join("\n"));
      setSelectedImportFileName(file.name);
      setImportError(null);
      setLevels((prev) => sortLevelsById([...prev, ...parsedLevels]));
      setSelectedLevelId(parsedLevels[0].id);
      setSaveStatus(`已导入 ${parsedLevels.length} 个关卡${normalizationMessages.length ? `；${normalizationMessages[0]}` : ""}`);
    } catch (error) {
      console.error("Failed to import excel file", error);
      setImportError("Excel 文件读取失败，请确认文件格式为 .xlsx、.xls 或 .csv。");
    } finally {
      event.target.value = "";
    }
  };

  const handleSaveGame = () => {
    const saveData = createSaveData(levels, selectedLevelId, displayLanguage, levelTranslations, gridState, splitCellState);
    safeSetStorageItem(STORAGE_KEYS.saveData, JSON.stringify(saveData));
    setSaveStatus(`已存档：${new Date(saveData.savedAt).toLocaleString()}`);
  };

  const handleExportSaveFile = () => {
    const saveData = createSaveData(levels, selectedLevelId, displayLanguage, levelTranslations, gridState, splitCellState);
    const blob = new Blob([JSON.stringify(saveData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `logic-grid-save-${Date.now()}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setSaveStatus("已导出存档文件");
  };

  const handleImportSaveFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!isAppSaveData(parsed)) {
        setSaveStatus("导入的存档文件格式无效");
        return;
      }

      setLevels(sortLevelsById(parsed.levels));
      setSelectedLevelId(parsed.selectedLevelId || parsed.levels[0]?.id || 0);
      setDisplayLanguage(parsed.displayLanguage || "zh");
      setLevelTranslations(parsed.levelTranslations || {});
      setGridState(parsed.gridState || {});
      setSplitCellState(parsed.splitCellState || {});
      safeSetStorageItem(STORAGE_KEYS.saveData, JSON.stringify(parsed));
      setSaveStatus(`已导入存档：${new Date(parsed.savedAt).toLocaleString()}`);
    } catch (error) {
      console.error(error);
      setSaveStatus("导入存档失败");
    } finally {
      event.target.value = "";
    }
  };

  const handleLoadGame = () => {
    const savedRaw = safeGetStorageItem(STORAGE_KEYS.saveData);
    if (!savedRaw) {
      setSaveStatus("未找到存档");
      return;
    }

    try {
      const parsed = JSON.parse(savedRaw);
      if (!isAppSaveData(parsed)) {
        setSaveStatus("存档格式无效");
        return;
      }

      setLevels(sortLevelsById(parsed.levels));
      setSelectedLevelId(parsed.selectedLevelId || parsed.levels[0]?.id || 0);
      setDisplayLanguage(parsed.displayLanguage || "zh");
      setLevelTranslations(parsed.levelTranslations || {});
      setGridState(parsed.gridState || {});
      setSplitCellState(parsed.splitCellState || {});
      setSaveStatus(`已读档：${new Date(parsed.savedAt).toLocaleString()}`);
    } catch (error) {
      console.error("Failed to load save data", error);
      setSaveStatus("读档失败");
    }
  };

  const handleDeleteLevel = (levelId: number) => {
    const target = levels.find((level) => level.id === levelId);
    if (!target) {
      return;
    }

    const confirmed = window.confirm(`确定删除关卡 ${target.id} - ${target.themeCn} 吗？`);
    if (!confirmed) {
      return;
    }

    const nextLevels = levels.filter((level) => level.id !== levelId);
    setLevels(sortLevelsById(nextLevels));
    if (selectedLevelId === levelId) {
      setSelectedLevelId(nextLevels[0]?.id || 0);
    }
    setSaveStatus(nextLevels.length ? `已删除关卡 ${target.id}` : "已删除最后一个关卡，当前列表为空");
  };

  const handleClearImportedLevels = () => {
    if (!levels.length) {
      setSaveStatus("当前没有可清除的导入关卡");
      return;
    }

    const confirmed = window.confirm("确定全局清除已导入关卡并恢复到系统内置关卡吗？这会同时清空当前存档中的关卡列表。 ");
    if (!confirmed) {
      return;
    }

    setLevels([]);
    setSelectedLevelId(0);
    setGridState({});
    setSplitCellState({});
    setSelectedImportFileName("");
    safeRemoveStorageItem(STORAGE_KEYS.saveData);
    setSaveStatus("已全局清除所有关卡，当前列表为空");
  };

  // Score evaluation
  const score = activeLevel ? activeLevel.columns.reduce((total, col) => {
    let matches = 0;
    activeLevel.rows.forEach(row => {
      const splitConfig = getSplitCellConfig(col.id, row.id);
      if (splitConfig) {
        const values = splitCellState[getSplitCellStateKey(col.id, row.id)] || ["", ""];
        if (isSplitCellSolved(values, splitConfig.answers)) {
          matches += 2;
        }
        return;
      }

      if (gridState[col.id]?.[row.id] === activeLevel.solutions[col.id]?.[row.id]) {
        matches++;
      }
    });
    return total + matches;
  }, 0) : 0;

  const splitCellBonus = activeLevel?.specialCells?.splitCells?.length || 0;
  const totalCells = activeLevel ? activeLevel.columns.length * activeLevel.rows.length + splitCellBonus : 0;
  const isWinning = !!activeLevel && totalCells > 0 && score === totalCells;
  const columnCount = activeLevel?.columns.length || 0;
  const compactBoard = columnCount >= 5;
  const denseBoard = columnCount >= 7;
  const rowHeaderWidthClass = denseBoard ? "min-w-[120px]" : compactBoard ? "min-w-[140px]" : "min-w-[180px]";
  const columnWidthClass = denseBoard ? "min-w-[120px]" : compactBoard ? "min-w-[145px]" : "min-w-[190px]";
  const boardTableMinWidthClass = denseBoard ? "min-w-[980px]" : compactBoard ? "min-w-[920px]" : "min-w-[860px]";
  const boardHeaderPaddingClass = denseBoard ? "p-2.5" : compactBoard ? "p-3" : "p-4";
  const boardCellPaddingClass = denseBoard ? "p-2" : compactBoard ? "p-2.5" : "p-3";
  const boardCellMinHeightClass = denseBoard ? "min-h-[74px]" : compactBoard ? "min-h-[80px]" : "min-h-[88px]";
  const boardTitleTextClass = denseBoard ? "text-xs" : compactBoard ? "text-[13px]" : "text-sm";
  const boardSelectTextClass = denseBoard ? "text-[10px] p-2" : compactBoard ? "text-[11px] p-2" : "text-xs p-2.5";
  const boardBadgeTextClass = denseBoard ? "text-[8px]" : "text-[9px]";
  const baseLevels = getBaseLevels(levels);
  const variantLevelsBySource = new Map<number, Level[]>();
  const batchProgressPercent = batchGenerationProgress.total
    ? Math.round((batchGenerationProgress.completed / batchGenerationProgress.total) * 100)
    : 0;
  const batchRangePreview = React.useMemo(() => {
    if (!batchRangeStart.trim() || !batchRangeEnd.trim()) {
      return { error: null as string | null, levels: [] as Level[] };
    }

    return getLevelsByDisplayRange(rangeSelectableLevels, batchRangeStart, batchRangeEnd);
  }, [rangeSelectableLevels, batchRangeStart, batchRangeEnd]);
  const batchThemeAssignmentsPreview = !batchRangePreview.error && batchRangePreview.levels.length
    ? buildThemeAssignments(batchRangePreview.levels, batchThemePoolText)
    : [];
  const customThemePool = parseThemePoolText(batchThemePoolText);
  levels
    .filter((level) => level.sourceLevelId != null)
    .forEach((level) => {
      const sourceId = level.sourceLevelId as number;
      const existing = variantLevelsBySource.get(sourceId) || [];
      existing.push(level);
      variantLevelsBySource.set(sourceId, existing);
    });

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans">
      {/* Top Header */}
      <header className="border-b border-slate-200 bg-white sticky top-0 z-50 px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="bg-indigo-600 p-2.5 rounded-xl shadow-md shadow-indigo-200">
            <Brain className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-800">
              逻辑矩阵谜题分析与推理器
            </h1>
            <p className="text-xs text-slate-500 font-mono mt-0.5">
              Logic Puzzle Level Architect • Theme Matrix Extraction
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <label className="text-xs bg-indigo-600 hover:bg-slate-800 text-white border border-indigo-600 shadow-sm transition-all px-4 py-2 rounded-lg font-medium cursor-pointer">
            批量导入 Excel
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleExcelImport}
              className="hidden"
            />
          </label>
          
          <div className="h-6 w-[1px] bg-slate-200" />

          <button
            type="button"
            onClick={handleSaveGame}
            className="text-xs bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 shadow-sm transition-all px-4 py-2 rounded-lg font-medium"
          >
            存档
          </button>

          <button
            type="button"
            onClick={handleLoadGame}
            className="text-xs bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 shadow-sm transition-all px-4 py-2 rounded-lg font-medium"
          >
            读档
          </button>

          <button
            type="button"
            onClick={handleExportSaveFile}
            className="text-xs bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 shadow-sm transition-all px-4 py-2 rounded-lg font-medium"
          >
            导出存档
          </button>

          <label className="text-xs bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 shadow-sm transition-all px-4 py-2 rounded-lg font-medium cursor-pointer">
            导入存档
            <input
              type="file"
              accept=".json"
              onChange={handleImportSaveFile}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={handleClearImportedLevels}
            className="text-xs bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 shadow-sm transition-all px-4 py-2 rounded-lg font-medium"
          >
            全局清除导入关卡
          </button>

          <button
            type="button"
            onClick={handleExportGeneratedLevelsExcel}
            className="text-xs bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 shadow-sm transition-all px-4 py-2 rounded-lg font-medium"
          >
            导出生成关卡
          </button>

          {/* User Profile Emblem */}
          <div className="text-right hidden md:block font-mono text-xs text-slate-500">
            <span className="font-semibold text-indigo-600">Onboarding Phase</span> • Verified Matrix
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
        
        {/* Left column: Level selector */}
        <div className="lg:col-span-4 flex flex-col gap-6">
          
          {/* Level Selector Block */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2">
              <Compass className="h-4 w-4 text-indigo-600" /> 关卡选单选择
            </h3>

            <div className="mb-4 flex items-center gap-2">
              <input
                type="number"
                min="1"
                value={levelJumpInput}
                onChange={(e) => setLevelJumpInput(e.target.value)}
                placeholder="输入关卡号"
                className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
              <button
                type="button"
                onClick={handleLevelJump}
                className="px-3 py-2 rounded-xl text-xs font-medium bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-100"
              >
                跳转
              </button>
            </div>

            <div className="flex flex-col gap-2.5">
              {!levels.length && (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
                  当前没有关卡，请先使用顶部的 `批量导入 Excel` 导入。
                </div>
              )}
              {baseLevels.map((lvl) => {
                const variants = variantLevelsBySource.get(lvl.id) || [];
                const displayGroup = [lvl, ...variants];

                return (
                  <div key={lvl.id} className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {displayGroup.map((groupLevel, index) => (
                      <button
                        key={groupLevel.id}
                        type="button"
                        onClick={() => setSelectedLevelId(groupLevel.id)}
                        className={`w-full p-4 rounded-xl border transition-all duration-200 flex items-center justify-between gap-3 group ${
                          selectedLevelId === groupLevel.id
                            ? "bg-indigo-50/50 border-indigo-500 shadow-sm text-indigo-950"
                            : "bg-white border-slate-200 hover:border-slate-300 text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs text-indigo-600 font-bold">LV.{groupLevel.id}</span>
                            <span className="font-semibold text-sm">{groupLevel.themeCn}</span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-slate-500 font-mono">
                            <span>{index === 0 ? "原关" : `新关 ← LV.${groupLevel.sourceLevelId}`}</span>
                            <span>•</span>
                            <span>难度: {groupLevel.difficulty}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              handleDeleteLevel(groupLevel.id);
                            }}
                            className="p-2 rounded-lg border border-slate-200 bg-white text-slate-400 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 transition"
                            title="删除关卡"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>

            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
              {saveStatus}
            </div>
          </div>
        </div>

        {/* Right column: Main Interactive Board & Editor */}
        <div className="lg:col-span-8 flex flex-col gap-6">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <button
              type="button"
              onClick={() => setShowApiWorkspace((prev) => !prev)}
              className="w-full px-6 py-4 flex items-center justify-between text-left hover:bg-slate-50 transition-colors"
            >
              <div>
                <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                  <Network className="h-4 w-4 text-indigo-600" />
                  API 设置工作区
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  可折叠管理 API、模型与连接检测。
                </p>
              </div>
              <ChevronRight className={`h-4 w-4 text-slate-400 transition-transform ${showApiWorkspace ? "rotate-90 text-indigo-600" : ""}`} />
            </button>

            {showApiWorkspace && (
              <div className="border-t border-slate-100 p-6 grid grid-cols-1 xl:grid-cols-2 gap-6">
              <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5 space-y-4">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-widest text-slate-500">API Settings</h4>
                  <p className="mt-1 text-[11px] text-slate-500">支持 Gemini 官方、Gemini 原生接口以及 OpenAI 兼容接口。</p>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-600">Provider</span>
                  <select
                    value={apiConfig.provider}
                    onChange={(e) => updateStoredConfig(setApiConfig, { provider: e.target.value as RuntimeApiConfig["provider"] })}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  >
                    <option value="openai-compatible">OpenAI-compatible</option>
                    <option value="gemini-official">Gemini official</option>
                    <option value="gemini-native">Gemini native</option>
                  </select>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-600">API Key</span>
                  <input
                    type="password"
                    value={apiConfig.apiKey}
                    onChange={(e) => updateStoredConfig(setApiConfig, { apiKey: e.target.value })}
                    placeholder="输入你的 API Key"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </label>

                {apiConfig.provider !== "gemini-official" && (
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-slate-600">API Base URL</span>
                    <input
                      type="url"
                      value={apiConfig.apiBaseUrl}
                      onChange={(e) => updateStoredConfig(setApiConfig, { apiBaseUrl: e.target.value })}
                      placeholder={apiConfig.provider === "openai-compatible" ? "https://your-domain.example/v1" : "https://generativelanguage.googleapis.com/v1beta"}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  </label>
                )}

                {apiConfig.provider === "openai-compatible" && (
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-slate-600">Chat Completions Path</span>
                    <input
                      type="text"
                      value={apiConfig.apiPath}
                      onChange={(e) => updateStoredConfig(setApiConfig, { apiPath: e.target.value })}
                      placeholder="/chat/completions"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  </label>
                )}

                <div className="rounded-xl border border-slate-200 bg-white p-3 text-[11px] text-slate-500 leading-relaxed">
                  当前配置仅写入本地存储键：`{STORAGE_PREFIX}_*`。未改动输入项时，不会覆盖你已有的 API 设置。
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <button
                    type="button"
                    onClick={handleConnectionTest}
                    disabled={connectionTesting}
                    className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 ${
                      connectionTesting
                        ? "bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200"
                        : "bg-slate-900 hover:bg-indigo-600 text-white"
                    }`}
                  >
                    <Network className="h-4 w-4" />
                    {connectionTesting ? "连接检测中..." : "检测 API 连接"}
                  </button>

                  <div
                    className={`text-xs rounded-xl px-3 py-2 border ${
                      connectionStatus.kind === "success"
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : connectionStatus.kind === "error"
                        ? "bg-rose-50 text-rose-700 border-rose-200"
                        : "bg-white text-slate-500 border-slate-200"
                    }`}
                  >
                    {connectionStatus.message}
                  </div>
                </div>
              </section>

              <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5 space-y-4">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-widest text-slate-500">Model Settings</h4>
                  <p className="mt-1 text-[11px] text-slate-500">模型设置始终独立显示，不会因为 Provider 切换而丢失。</p>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-600">Text Model</span>
                  <input
                    list="text-model-options"
                    value={apiConfig.textModel}
                    onChange={(e) => updateStoredConfig(setApiConfig, { textModel: e.target.value })}
                    placeholder="输入文本模型名称"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                  <datalist id="text-model-options">
                    {TEXT_MODEL_OPTIONS.map((model) => (
                      <option key={model} value={model} />
                    ))}
                  </datalist>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-600">Image Model</span>
                  <input
                    list="image-model-options"
                    value={apiConfig.imageModel}
                    onChange={(e) => updateStoredConfig(setApiConfig, { imageModel: e.target.value })}
                    placeholder="输入图像模型名称"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                  <datalist id="image-model-options">
                    {IMAGE_MODEL_OPTIONS.map((model) => (
                      <option key={model} value={model} />
                    ))}
                  </datalist>
                </label>

                <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-4 text-xs text-slate-600 leading-relaxed space-y-2">
                  <p><b>OpenAI-compatible</b> 推荐填写你自己的 `Base URL`、`API Key`、`/chat/completions` 路径与模型名。</p>
                  <p><b>Gemini official</b> 只需要 Key 和模型名。</p>
                  <p><b>Gemini native</b> 可填写自定义 Gemini 兼容 Base URL 与模型名。</p>
                </div>
              </section>
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <button
              type="button"
              onClick={() => setShowReplacementWorkspace((prev) => !prev)}
              className="w-full px-6 py-4 flex items-center justify-between text-left hover:bg-slate-50 transition-colors"
            >
              <div>
                <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-indigo-600" />
                  关卡生成器
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  基于已导入关卡的结构与线索语料，批量生成同类型的新主题关卡。
                </p>
              </div>
              <ChevronRight className={`h-4 w-4 text-slate-400 transition-transform ${showReplacementWorkspace ? "rotate-90 text-indigo-600" : ""}`} />
            </button>

            {showReplacementWorkspace && (
              <div className="border-t border-slate-100 p-6 space-y-4">
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowValidationWorkspace((prev) => !prev)}
                    className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-slate-50 transition-colors"
                  >
                    <div>
                      <h4 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                        <Check className="h-4 w-4 text-indigo-600" />
                        关卡检测
                      </h4>
                      <p className="mt-1 text-xs text-slate-500">
                        只读检查全部关卡的结构、线索引用、特殊机制和答案完整性。
                      </p>
                    </div>
                    <ChevronRight className={`h-4 w-4 text-slate-400 transition-transform ${showValidationWorkspace ? "rotate-90 text-indigo-600" : ""}`} />
                  </button>

                  {showValidationWorkspace && (
                    <div className="border-t border-slate-100 p-4 space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <label className="block space-y-1.5">
                          <span className="text-xs font-medium text-slate-600">检测范围起点（当前列表序号）</span>
                          <input
                            type="number"
                            min="1"
                            value={validationRangeStart}
                            onChange={(e) => setValidationRangeStart(e.target.value)}
                            placeholder="留空表示检测全部"
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                          />
                        </label>

                        <label className="block space-y-1.5">
                          <span className="text-xs font-medium text-slate-600">检测范围终点（当前列表序号）</span>
                          <input
                            type="number"
                            min="1"
                            value={validationRangeEnd}
                            onChange={(e) => setValidationRangeEnd(e.target.value)}
                            placeholder="留空表示检测全部"
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                          />
                        </label>
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={handleRunLevelValidation}
                          className="px-4 py-2 rounded-xl text-xs font-medium bg-indigo-600 hover:bg-slate-800 text-white"
                        >
                          开始检测全部关卡
                        </button>
                      </div>

                      {!validationReports.length && (
                        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
                          点击上方按钮后会生成检测报告。
                        </div>
                      )}

                      <div className="space-y-3">
                        {validationReports.map((report) => (
                          <div key={report.levelId} className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
                            <div className="flex items-center justify-between gap-3">
                              <div>
                                <div className="text-sm font-semibold text-slate-800">关卡 {report.levelId} - {report.themeCn}</div>
                                <div className="text-[11px] text-slate-500">Theme: {report.theme}</div>
                              </div>
                              <span className={`px-2 py-1 rounded-lg text-[11px] font-bold ${
                                report.status === "pass"
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : report.status === "warning"
                                  ? "bg-amber-50 text-amber-700 border border-amber-200"
                                  : "bg-rose-50 text-rose-700 border border-rose-200"
                              }`}>
                                {report.status === "pass" ? "通过" : report.status === "warning" ? "警告" : "错误"}
                              </span>
                            </div>

                            {report.issues.length ? (
                              <div className="space-y-1.5 text-xs text-slate-600">
                                {report.issues.map((issue, index) => (
                                  <div key={`${report.levelId}_${index}`} className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                                    {issue}
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div className="text-xs text-emerald-700 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2">
                                未发现结构问题。
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 bg-indigo-50/50 p-4 space-y-4">
                <div>
                  <div className="text-sm font-semibold text-slate-800">批量主题重建生成器</div>
                  <div className="mt-1 text-[11px] text-slate-600 leading-relaxed">
                    先学习全部已导入关卡的线索文风，再对你选定范围内的关卡做主题重建。系统会尽量保持每关的格数、特殊机制、线索总数、解锁方式和难度结构与原对照关一致。
                  </div>
                  <div className="mt-2 inline-flex items-center gap-2 rounded-full bg-white border border-slate-200 px-3 py-1 text-[11px] text-slate-600">
                    <span className="font-semibold text-indigo-700">当前可处理原关数量</span>
                    <span>{rangeSelectableLevels.length}</span>
                  </div>
                </div>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-slate-600">主题池（每行一个，可留空自动使用熟悉主题）</span>
                    <textarea
                      rows={5}
                      value={batchThemePoolText}
                      onChange={(e) => setBatchThemePoolText(e.target.value)}
                      placeholder={"办公室\n博物馆\n校园\n超市"}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500 leading-relaxed"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-slate-600">差异度控制</span>
                    <select
                      value={batchDiversityMode}
                      onChange={(e) => setBatchDiversityMode(e.target.value as BatchDiversityMode)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    >
                      <option value="balanced">平衡：保留较强可比性，适度拉开主题与元素差异</option>
                      <option value="high">高差异：优先更换元素、属性命名与主题域</option>
                      <option value="max">最大差异：尽量跨领域重建，仅保留文风、线索结构和机制骨架</option>
                    </select>
                    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-500 leading-relaxed">
                      系统主要学习原关卡的文风、线索节奏和推理结构；差异度越高，越会主动避开原关卡的主题、元素选择和属性命名。
                    </div>
                  </label>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-slate-600">处理范围起点（当前列表序号）</span>
                      <input
                        type="number"
                        min="1"
                        value={batchRangeStart}
                        onChange={(e) => setBatchRangeStart(e.target.value)}
                        placeholder="例如 1"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </label>

                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-slate-600">处理范围终点（当前列表序号）</span>
                      <input
                        type="number"
                        min="1"
                        value={batchRangeEnd}
                        onChange={(e) => setBatchRangeEnd(e.target.value)}
                        placeholder="例如 8"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </label>
                  </div>

                  {(batchRangeStart.trim() || batchRangeEnd.trim()) && (
                    <div className={`rounded-xl border px-4 py-3 text-xs ${
                      batchRangePreview.error
                        ? "border-rose-200 bg-rose-50 text-rose-700"
                        : "border-slate-200 bg-slate-50 text-slate-600"
                    }`}>
                      {batchRangePreview.error ? (
                        <div>{batchRangePreview.error}</div>
                      ) : batchRangePreview.levels.length ? (
                        <div className="space-y-2">
                          <div>当前范围命中 {batchRangePreview.levels.length} 个关卡</div>
                          <div className="flex flex-wrap gap-1.5">
                            {batchRangePreview.levels.map((level) => (
                              <span key={level.id} className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-mono text-slate-700">
                                LV.{level.id} {level.themeCn}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div>当前范围没有命中关卡</div>
                      )}
                    </div>
                  )}

                  {!batchRangePreview.error && batchRangePreview.levels.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs text-slate-600">
                      <div className="font-semibold text-slate-700">主题组映射预览</div>
                      {batchThemeAssignmentsPreview.length > customThemePool.length && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800">
                          你当前提供了 {customThemePool.length} 个主题，但本次范围内识别出了 {batchThemeAssignmentsPreview.length} 个原主题组。前 {customThemePool.length} 组会优先使用你提供的主题，其余 {batchThemeAssignmentsPreview.length - customThemePool.length} 组将自动使用系统内置熟悉主题补齐。
                        </div>
                      )}
                      <div className="space-y-2">
                        {batchThemeAssignmentsPreview.map((assignment, index) => (
                          <div key={`${assignment.key}_${index}`} className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                            <div className="font-medium text-slate-700">原主题：{assignment.themeCn} ({assignment.theme})</div>
                            <div className="mt-1 text-indigo-700">新主题：{assignment.assignedThemeCn} ({assignment.assignedTheme})</div>
                            <div className="mt-1 text-slate-500">来源：{index < customThemePool.length ? "你提供的主题池" : "系统内置熟悉主题"}</div>
                            <div className="mt-1 text-slate-500">覆盖关卡：{assignment.levels.map((level) => `LV.${level.id}`).join("、")}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-slate-600">并发处理上限（1-200）</span>
                    <input
                      type="number"
                      min="1"
                      max="200"
                      value={batchConcurrency}
                      onChange={(e) => setBatchConcurrency(e.target.value)}
                      placeholder="默认 8"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  </label>

                  <div className="flex justify-end">
                    <div className="flex flex-col sm:flex-row gap-3">
                      {replacementGenerating && (
                        <button
                          type="button"
                          onClick={() => setBatchGenerationPaused((prev) => !prev)}
                          className="px-5 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200"
                        >
                          {batchGenerationPaused ? "继续生成" : "暂停生成"}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleGenerateBatchReplacementLevels()}
                        disabled={replacementGenerating || !levels.length}
                        className={`px-5 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 ${
                          replacementGenerating || !levels.length
                            ? "bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200"
                            : "bg-indigo-600 hover:bg-slate-800 text-white shadow-md shadow-indigo-600/10"
                        }`}
                      >
                        <Sparkles className="h-4 w-4" />
                        {replacementGenerating ? "批量生成中..." : "按范围批量生成新主题关卡"}
                      </button>
                    </div>
                  </div>

                  {replacementGenerating && batchGenerationProgress.total > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
                      <div className="flex items-center justify-between text-xs text-slate-600">
                        <span>{batchGenerationProgress.completed === 0 ? "准备生成" : batchGenerationProgress.completed === batchGenerationProgress.total ? "生成完成" : "正在生成"}</span>
                        <span>{batchGenerationProgress.completed}/{batchGenerationProgress.total} · {batchProgressPercent}%</span>
                      </div>
                      <div className="flex flex-wrap gap-2 text-[11px] text-slate-600">
                        <span className="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200">总数 {batchGenerationProgress.total}</span>
                        <span className="px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700">成功 {batchGenerationSuccessCount}</span>
                        <span className="px-2 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-700">失败 {batchGenerationFailureCount}</span>
                      </div>
                      <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                        <div
                          className="bg-indigo-600 h-2 rounded-full transition-all duration-300"
                          style={{ width: `${batchGenerationProgress.total ? (batchGenerationProgress.completed / batchGenerationProgress.total) * 100 : 0}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {batchGenerationError && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
                      {batchGenerationError}
                    </div>
                  )}

                  {batchGenerationFailures.length > 0 && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="text-sm font-semibold text-amber-800">失败关卡列表</div>
                          <div className="text-[11px] text-amber-700 mt-1">以下关卡本轮批量生成失败，可以单独重试。</div>
                        </div>
                        <button
                          type="button"
                          onClick={handleRetryFailedBatchLevels}
                          className="px-4 py-2 rounded-xl text-xs font-medium bg-white hover:bg-amber-100 text-amber-800 border border-amber-200"
                        >
                          重试失败关卡
                        </button>
                      </div>

                      <div className="space-y-2">
                        {batchGenerationFailures.map((failure) => (
                          <div key={failure.levelId} className="rounded-lg border border-amber-200 bg-white px-3 py-2 text-[11px] text-slate-700">
                            <div className="font-semibold">关卡 {failure.levelId} - {failure.themeCn}</div>
                            <div className="mt-1 text-amber-700">{failure.message}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-[11px] text-slate-600 leading-relaxed">
                  先设定一个新的目标主题，再选择需要批量处理的原关范围。系统会学习全部已导入关卡中的线索话术和结构表达，再按选定范围生成同结构对照关卡。特殊机制、格数、线索总数与解锁关系都应与各自对照关保持一致。若你部署在 Vercel，云端实际使用的是 `api/[...route].js` 这条 serverless 接口，更新本地后还需要重新部署云端才会生效。
                </div>

              </div>
            )}
          </div>

          {/* Level Winning State banner */}
          {activeLevel && isWinning && (
            <div className="bg-emerald-50 border border-emerald-200 p-5 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-4 shadow-sm text-emerald-900">
              <div className="flex items-center gap-3.5">
                <span className="text-3xl">🎉</span>
                <div>
                  <h4 className="font-bold text-base text-emerald-800">逻辑推演完全正确！</h4>
                  <p className="text-xs text-emerald-600 mt-1">所有的行 and 列关系完全闭合并且满足全部线索判定条件。</p>
                </div>
              </div>
              <button 
                onClick={() => resetLevelState(activeLevel)}
                className="text-xs font-bold px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-md transition-all flex items-center gap-2 shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                重新游玩
              </button>
            </div>
          )}

          {activeLevel ? (
          <>
          {/* Main Visual interactive panel */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            
            <div className="border-b border-slate-100 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                  <span className="font-mono py-0.5 px-2 rounded bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-bold">关卡 {activeLevel.id}</span>
                  {activeLevel.themeCn} ({activeLevel.difficulty})
                </h2>
                <p className="text-xs text-slate-500 mt-1.5">
                  点击表格中的单元格，为其配置其推导选项。右下角的线索条件会随你的决策不断核对！
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handleToggleDisplayLanguage}
                  disabled={translationLoading || !selectedLevel}
                  className={`text-xs px-3 py-1.5 rounded-lg border font-medium flex items-center gap-1.5 transition-all ${
                    translationLoading || !selectedLevel
                      ? "bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed"
                      : "bg-white hover:bg-slate-50 border-slate-200 text-slate-600"
                  }`}
                >
                  {translationLoading ? "翻译中..." : activeDisplayLanguage === "zh" ? "切换英文" : "切换中文"}
                </button>

                <button
                  onClick={() => setShowSolution(!showSolution)}
                  className={`text-xs px-3 py-1.5 rounded-lg border font-medium flex items-center gap-1.5 transition-all ${
                    showSolution 
                      ? "bg-amber-50 border-amber-300 text-amber-700" 
                      : "bg-white hover:bg-slate-50 border-slate-200 text-slate-600"
                  }`}
                >
                  <Lightbulb className="h-3.5 w-3.5 text-amber-500" />
                  {showSolution ? "隐藏上帝视角答案" : "开启上帝视角提示"}
                </button>

                <button
                  onClick={triggerAutoSolve}
                  className="text-xs px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold border border-indigo-100 shadow-sm transition"
                >
                  秒解答卷
                </button>

                <button
                  onClick={() => resetLevelState(activeLevel)}
                  className="p-1.5 bg-white text-slate-400 hover:text-rose-500 rounded-lg border border-slate-200 hover:bg-slate-50 transition"
                  title="重置"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Grid Container */}
            <div className="p-4 sm:p-6 overflow-x-auto">
              <div className="w-full">
                <table className={`border-collapse table-fixed w-full ${boardTableMinWidthClass}`}>
                  <thead>
                    <tr>
                      {/* Empty Top-Left Cell */}
                      <th className={`${rowHeaderWidthClass} ${boardHeaderPaddingClass} border border-slate-200 bg-slate-50 text-slate-500 text-xs font-mono font-normal uppercase text-left sticky left-0 z-10`}>
                        属性维度 / 横列
                      </th>
                      {/* Column items */}
                      {activeLevel.columns.map((col) => (
                        <th 
                          key={col.id} 
                          className={`${columnWidthClass} ${boardHeaderPaddingClass} border border-slate-200 bg-slate-50 font-semibold text-slate-700 ${boardTitleTextClass}`}
                        >
                          <div className="flex flex-col items-center gap-1.5">
                            {/* Visual Avatar Placeholder */}
                            <div className={`${denseBoard ? "h-6 w-6 text-[10px]" : compactBoard ? "h-7 w-7 text-[11px]" : "h-8 w-8 text-xs"} rounded-lg bg-indigo-50 border border-indigo-200 flex items-center justify-between text-indigo-700 font-mono font-bold shrink-0`}>
                              <span className="mx-auto">{col.id}</span>
                            </div>
                            <span>{col.name}</span>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {activeLevel.rows.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50/40 bg-white">
                        {/* Row attribute label */}
                        <td className={`${rowHeaderWidthClass} ${boardHeaderPaddingClass} border border-slate-200 bg-slate-50 text-slate-600 font-medium text-xs sticky left-0 z-10`}>
                          {row.name}
                        </td>

                        {/* Interactive grid cells */}
                        {activeLevel.columns.map((col) => {
                          const currentVal = gridState[col.id]?.[row.id] || "";
                          const correctVal = activeLevel.solutions[col.id]?.[row.id];
                          const hasConflict = hasRowConflict(col.id, row.id, currentVal);
                          const isIncorrect = currentVal && currentVal !== correctVal;
                          const showCorrectHint = showSolution && correctVal;
                          const splitConfig = getSplitCellConfig(col.id, row.id);
                          const linkedGroupStyle = getLinkedGroupStyle(col.id, row.id);
                          const lockedConfig = getLockedRequirement(col.id, row.id);
                          const isUnlocked = isLockedCellUnlocked(col.id, row.id);
                          const splitValues = splitCellState[getSplitCellStateKey(col.id, row.id)] || ["", ""];
                          const availableOptions = getAvailableOptionsForCell(col.id, row.id);
                          const splitOptionsLeft = getAvailableOptionsForSplitSlot(col.id, row.id, 0);
                          const splitOptionsRight = getAvailableOptionsForSplitSlot(col.id, row.id, 1);

                          return (
                            <td 
                              key={`${col.id}_${row.id}`} 
                              className={`${boardCellPaddingClass} border border-slate-200 bg-white relative group ${boardCellMinHeightClass} ${columnWidthClass} align-middle ${linkedGroupStyle}`}
                            >
                              {lockedConfig && !isUnlocked && (
                                <div className="absolute inset-0 bg-slate-50/92 border border-slate-200 rounded-sm flex flex-col items-center justify-center gap-1 z-10">
                                  <Lock className="h-5 w-5 text-slate-600" />
                                  <span className="text-[10px] font-mono text-slate-500">{lockedConfig.requiredFilledCount}</span>
                                </div>
                              )}

                              <div className="absolute top-2 left-2 flex flex-wrap gap-1 z-[1]">
                                {linkedGroupStyle && (
                                  <span className={`px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 font-bold text-indigo-700 ${boardBadgeTextClass}`}>
                                    关联
                                  </span>
                                )}
                                {splitConfig && (
                                  <span className={`px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 font-bold text-amber-700 ${boardBadgeTextClass}`}>
                                    双答案
                                  </span>
                                )}
                                {lockedConfig && (
                                  <span className={`px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-bold text-slate-600 flex items-center gap-1 ${boardBadgeTextClass}`}>
                                    <Lock className="h-2.5 w-2.5" />
                                    锁定
                                  </span>
                                )}
                              </div>

                              {/* Corner status tag like the screenshot fold */}
                              {currentVal && (
                                <div className={`absolute top-0 right-0 w-3.5 h-3.5 rounded-bl-md border-b border-l ${
                                  isIncorrect 
                                    ? "bg-rose-500/10 border-rose-300" 
                                    : "bg-emerald-500/10 border-emerald-300"
                                }`} />
                              )}

                              <div className={`flex flex-col gap-1 w-full justify-center ${denseBoard ? "pt-4" : "pt-5"}`}>
                                {splitConfig ? (
                                  <div className={`grid grid-cols-[1fr_auto_1fr] items-center ${denseBoard ? "gap-1" : "gap-2"}`}>
                                    <select
                                      value={splitValues[0]}
                                      onChange={(e) => handleSplitCellChange(col.id, row.id, 0, e.target.value)}
                                      className={`w-full rounded-lg border border-slate-200 bg-white text-slate-700 cursor-pointer transition focus:outline-none focus:ring-1 focus:ring-indigo-500 ${boardSelectTextClass}`}
                                    >
                                      <option value="">答案 1</option>
                                      {splitOptionsLeft.map((option) => (
                                        <option key={option} value={option}>
                                          {option}
                                        </option>
                                      ))}
                                    </select>

                                    <span className={`${denseBoard ? "text-sm" : "text-lg"} text-slate-300 font-bold select-none`}>/</span>

                                    <select
                                      value={splitValues[1]}
                                      onChange={(e) => handleSplitCellChange(col.id, row.id, 1, e.target.value)}
                                      className={`w-full rounded-lg border border-slate-200 bg-white text-slate-700 cursor-pointer transition focus:outline-none focus:ring-1 focus:ring-indigo-500 ${boardSelectTextClass}`}
                                    >
                                      <option value="">答案 2</option>
                                      {splitOptionsRight.map((option) => (
                                        <option key={option} value={option}>
                                          {option}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                ) : (
                                  <select
                                    value={currentVal}
                                    disabled={!isUnlocked}
                                    onChange={(e) => handleCellChange(col.id, row.id, e.target.value)}
                                    className={`w-full rounded-lg border bg-white text-slate-700 cursor-pointer transition focus:outline-none focus:ring-1 ${boardSelectTextClass} ${
                                      !isUnlocked
                                        ? "border-slate-200 text-slate-300 cursor-not-allowed"
                                        : hasConflict 
                                        ? "border-amber-400 focus:ring-amber-400 focus:border-amber-400" 
                                        : isIncorrect && currentVal
                                        ? "border-rose-400 focus:ring-rose-400" 
                                        : currentVal
                                        ? "border-emerald-400 text-emerald-700 focus:ring-emerald-400"
                                        : "border-slate-200 text-slate-500 hover:border-slate-300"
                                    }`}
                                  >
                                    <option value="">-- 选择/放置答案 --</option>
                                    {availableOptions.map((option) => (
                                      <option key={option} value={option}>
                                        {option}
                                      </option>
                                    ))}
                                  </select>
                                )}

                                {/* Helper solution tips underneath (if showSolution toggled) */}
                                {showCorrectHint && !splitConfig && currentVal !== correctVal && (
                                  <div className="text-[10px] text-amber-700 font-sans px-1 mt-0.5 select-none bg-amber-500/10 py-0.5 rounded border border-amber-500/15">
                                    答案: {correctVal}
                                  </div>
                                )}

                                {showCorrectHint && splitConfig && (
                                  <div className="text-[10px] text-amber-700 font-sans px-1 mt-0.5 select-none bg-amber-500/10 py-0.5 rounded border border-amber-500/15">
                                    答案: {splitConfig.answers[0]} / {splitConfig.answers[1]}
                                  </div>
                                )}

                                 {/* Error / Warning badges */}
                                 {hasConflict && (
                                   <div className="text-[9px] text-amber-600 font-medium px-1 flex items-center gap-1">
                                     <AlertCircle className="h-3 w-3 inline shrink-0" />
                                     与其他格选择冲突
                                    </div>
                                  )}

                                 {linkedGroupStyle && (
                                    <div className="text-[9px] text-indigo-600 font-medium px-1">开局关联格</div>
                                  )}

                                 {splitConfig && (
                                    <div className="text-[9px] text-slate-500 font-medium px-1">开局多个答案格</div>
                                  )}

                                 {lockedConfig && (
                                    <div className="text-[9px] text-slate-500 font-medium px-1">
                                      {isUnlocked ? "锁已解开" : `上锁格：需先填满 ${lockedConfig.requiredFilledCount} 个内容`}
                                    </div>
                                  )}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Score Tracker Bar */}
            <div className="bg-slate-50 border-t border-slate-200 px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-slate-500 font-mono">谜题进度:</span>
                <div className="w-32 bg-slate-200 rounded-full h-2">
                  <div 
                    className="bg-gradient-to-r from-emerald-500 to-teal-400 h-2 rounded-full transition-all duration-300"
                    style={{ width: `${(score / totalCells) * 100}%` }}
                  />
                </div>
                <span className="font-mono text-emerald-600 font-bold">{score}/{totalCells} 精准填对</span>
              </div>

              <div className="text-slate-500 text-center font-mono font-medium">
                满足谜题约束代表成功，冲突将高亮警示。
              </div>
            </div>
          </div>

          {/* Logic Puzzle Sections Tab Panels */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-6">
            
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <Brain className="h-4 w-4 text-indigo-600" />
                关卡线索板 (Clue Panel - 响应式卡片)
              </h3>
              <span className="text-xs text-slate-400 font-mono">
                线索达成会自动完成消失
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {activeLevel.clues.map((clue) => {
                const status = getClueStatus(clue);

                if (status === "locked") {
                  return (
                    <div 
                      key={clue.id} 
                      className="bg-slate-55 bg-slate-50 border border-slate-200 p-4 rounded-xl flex items-center gap-3 select-none text-slate-450 opacity-60 relative overflow-hidden"
                    >
                      <div className="p-2 bg-slate-100 rounded-lg">
                        <Lock className="h-4 w-4 text-slate-400" />
                      </div>
                      <div className="flex-1 text-xs">
                        <div className="font-mono text-[10px] uppercase tracking-wider text-slate-450 font-bold">线索 {clue.id} • 暂时上锁</div>
                        <p className="mt-1 font-sans text-slate-400">完成相邻或关联推理单元格，以在此解锁更深线索</p>
                      </div>
                    </div>
                  );
                }

                const isSatisfied = status === "satisfied";

                return (
                  <div
                    key={clue.id}
                    className={`p-4 rounded-xl border transition-all duration-300 flex items-start gap-3 relative overflow-hidden ${
                      isSatisfied
                        ? "bg-emerald-50/20 border-emerald-250/30 opacity-60 line-through text-slate-400"
                        : "bg-white border-slate-200 hover:border-slate-300 text-slate-700"
                    }`}
                  >
                    {/* Visual indicator bar */}
                    <div className={`absolute top-0 bottom-0 left-0 w-1 ${
                      isSatisfied ? "bg-emerald-400" : "bg-indigo-500"
                    }`} />

                    <div className={`p-2 rounded-lg shrink-0 ${
                      isSatisfied ? "bg-emerald-50 text-emerald-600 border border-emerald-100" : "bg-slate-55 bg-slate-50 text-slate-500 border border-slate-100"
                    }`}>
                      {isSatisfied ? <Check className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
                    </div>

                    <div className="flex-1 text-xs leading-relaxed">
                      <div className="flex items-center gap-1.5 font-mono text-[10px] text-slate-400">
                        <span>线索 {clue.id}</span>
                        {clue.isInitial ? (
                          <span className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-1 rounded transform scale-90">初始</span>
                        ) : (
                          <span className="bg-indigo-55 bg-indigo-50 border border-indigo-100 text-indigo-700 px-1 rounded transform scale-90">隐藏解锁</span>
                        )}
                      </div>
                      <p className="mt-1 font-medium">{clue.text}</p>
                      
                      {/* Interactive relation triggers visualization */}
                      <div className="mt-2.5 flex flex-wrap gap-1">
                        {clue.linkedCells.map((cell, idx) => (
                          <span 
                            key={idx}
                            className={`font-mono text-[9px] px-1.5 py-0.5 rounded border ${
                              doesCellMatchValue(activeLevel, gridState, splitCellState, cell.colId, cell.rowId, cell.value)
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200 font-bold"
                                : "bg-slate-50 text-slate-400 border-slate-100"
                            }`}
                          >
                            和格 {cell.colId}:{cell.value} 有关
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

          </div>

          </>
          ) : (
            <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 shadow-sm text-center space-y-3">
              <div className="text-sm font-bold text-slate-700">当前没有关卡</div>
              <p className="text-xs text-slate-500 leading-relaxed">
                你可以点击顶部的 `批量导入 Excel` 导入关卡，或者展开 `导入关卡数据表格` 继续处理文本数据。
              </p>
            </div>
          )}

        </div>

      </main>

      <footer className="border-t border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-450">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 font-mono text-slate-400">
          <span>逻辑关卡设计与表格拆解调试终端 © 2026. Made with Google AI Studio</span>
          <span>当前环境: CLOUD CONTAINER (PORT: {runtimePort})</span>
        </div>
      </footer>
    </div>
  );
}
