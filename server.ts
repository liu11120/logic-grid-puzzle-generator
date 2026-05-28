/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from "express";
import path from "path";
import dotenv from "dotenv";
import { GoogleGenAI, Type } from "@google/genai";

dotenv.config();
dotenv.config({ path: ".env.local", override: false });

// Helper to check if API key is effectively configured
function getGeminiApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY;
  if (!key || key === "MY_GEMINI_API_KEY" || key.trim() === "") {
    return null;
  }
  return key;
}

type ApiProvider = "gemini-native" | "gemini-official" | "openai-compatible";

interface RuntimeApiConfig {
  provider: ApiProvider;
  apiKey: string;
  apiBaseUrl: string;
  apiPath: string;
  textModel: string;
  imageModel: string;
}

const DEFAULT_RUNTIME_CONFIG: RuntimeApiConfig = {
  provider: "gemini-official",
  apiKey: "",
  apiBaseUrl: "",
  apiPath: "/chat/completions",
  textModel: "gemini-3.5-flash",
  imageModel: "gemini-3.1-flash-image-preview",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRuntimeApiConfig(value: unknown): value is Partial<RuntimeApiConfig> {
  if (!isRecord(value)) {
    return false;
  }

  return [undefined, "gemini-native", "gemini-official", "openai-compatible"].includes(value.provider as ApiProvider | undefined) &&
    [undefined, "string"].includes(typeof value.apiKey) &&
    [undefined, "string"].includes(typeof value.apiBaseUrl) &&
    [undefined, "string"].includes(typeof value.apiPath) &&
    [undefined, "string"].includes(typeof value.textModel) &&
    [undefined, "string"].includes(typeof value.imageModel);
}

function resolveRuntimeApiConfig(input: unknown): RuntimeApiConfig {
  const patch = isRuntimeApiConfig(input) ? input : {};
  return {
    provider: patch.provider || DEFAULT_RUNTIME_CONFIG.provider,
    apiKey: patch.apiKey?.trim() || getGeminiApiKey() || "",
    apiBaseUrl: patch.apiBaseUrl?.trim() || DEFAULT_RUNTIME_CONFIG.apiBaseUrl,
    apiPath: patch.apiPath?.trim() || DEFAULT_RUNTIME_CONFIG.apiPath,
    textModel: patch.textModel?.trim() || DEFAULT_RUNTIME_CONFIG.textModel,
    imageModel: patch.imageModel?.trim() || DEFAULT_RUNTIME_CONFIG.imageModel,
  };
}

function normalizeBaseUrl(baseUrl: string) {
  return baseUrl.replace(/\/+$/, "");
}

function buildUrl(baseUrl: string, pathName: string) {
  const normalizedBase = normalizeBaseUrl(baseUrl);
  const normalizedPath = pathName.startsWith("/") ? pathName : `/${pathName}`;
  return `${normalizedBase}${normalizedPath}`;
}

function extractJsonObject(text: string) {
  const trimmed = text.trim().replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```$/i, "").trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");

  if (start === -1 || end === -1 || end <= start) {
    throw new Error("Model response did not contain a JSON object.");
  }

  return JSON.parse(trimmed.slice(start, end + 1));
}

function buildAnalyzePrompt(tableText: string) {
  return `You are an expert logic grid puzzle (Einstein's Riddle) parsing assistant.
Analyze the following custom puzzle grid data, which contains level details, columns (entities), rows (categories), solutions (cell answers), and clue lists with their unlocking and disappearance conditions.

TABLE DATA:
${tableText}

Identify:
1. Columns (the core entities). Map them to ids like "A", "B", "C".
2. Rows (the attributes or categories). Map them to ids like "row1", "row2", "row3".
3. Available choices under each row category.
4. Solutions: a complete map of which column entity corresponds to which row attribute and value.
5. Initial revealed cells, if the source data includes any pre-filled known answers.
6. Clues list, with details for each clue:
   - "id": number
   - "text": translation / description of the clue in Chinese or English
   - "isInitial": boolean
   - "linkedCells": Array<{ "colId": string, "rowId": string, "value": string }>
   - "clearCondition": { "cells": Array<{ "colId": string, "rowId": string, "value": string }> }

Return only one JSON object with this structure:
{
  "difficulty": "Onboarding" | "Easy" | "Normal" | "Hard",
  "theme": "Home" | "Work" | "Custom",
  "themeCn": "主题名称",
  "columns": [{ "id": "A", "name": "ColumnName" }],
  "rows": [{ "id": "row1", "name": "RowName" }],
  "choices": { "row1": ["val1", "val2"] },
  "solutions": { "A": { "row1": "val1" } },
  "initialRevealedCells": { "A": { "row1": "val1" } },
  "clues": [{
    "id": 1,
    "text": "Clue text",
    "isInitial": true,
    "linkedCells": [{ "colId": "A", "rowId": "row1", "value": "val1" }],
    "clearCondition": { "cells": [{ "colId": "A", "rowId": "row1", "value": "val1" }] }
  }]
}`;
}

function buildReplacementPrompt(levelData: unknown, requestedTheme: string, requestedThemeCn: string) {
  const level = isRecord(levelData) ? levelData : {};
  const compactLevelData = {
    theme: level.theme,
    themeCn: level.themeCn,
    difficulty: level.difficulty,
    columns: Array.isArray(level.columns)
      ? level.columns.map((column: any) => ({ id: column?.id, name: column?.name }))
      : [],
    rows: Array.isArray(level.rows)
      ? level.rows.map((row: any) => ({ id: row?.id, name: row?.name }))
      : [],
    choices: level.choices,
    solutions: level.solutions,
    clueTexts: Array.isArray(level.clues)
      ? level.clues.map((clue: any) => clue?.text).filter(Boolean)
      : [],
  };

  return `You are a puzzle content adaptation assistant.
Based on the following logic-grid puzzle structure, generate a theme-equivalent replacement mapping that preserves the original puzzle logic but changes the content domain.

TARGET THEME KEY: ${requestedTheme || "auto-generate"}
TARGET THEME NAME: ${requestedThemeCn || "auto-generate"}

LEVEL DATA:
${JSON.stringify(compactLevelData, null, 2)}

Requirements:
1. Keep the puzzle structure unchanged.
2. Change the theme itself. The new content should clearly belong to a different theme/domain from the original.
3. Replace theme, column entity names, row category names, answer values, and only the key mapped terms inside clue wording.
4. Keep clue sentence style, wording rhythm, and original phrasing pattern as close to the original as possible.
5. Do NOT rewrite whole clue sentences unless a direct token replacement makes the sentence unnatural or logically awkward.
6. If a clue needs slight rewriting, return it in a separate clueRefinements list, and keep the rewritten sentence stylistically close to the original text.
7. Preserve clue logic relationships.
8. Generate 3 distinct candidate replacement plans.
9. Return concise replacement pairs in the format "old => new".
10. Include replacements for as many meaningful tokens as possible, especially column names, row names, and solution values.
11. For every replacement pair, provide a Chinese explanation or translation note.

Return only JSON with this structure:
{
  "candidates": [
    {
      "theme": "new_theme_key",
      "themeCn": "新的主题名称",
      "replacements": [
        { "from": "old text", "to": "new text", "noteCn": "中文说明" }
      ],
      "clueRefinements": [
        { "from": "original clue text", "to": "refined clue text", "noteCn": "为什么需要微调" }
      ]
    }
  ]
}`;
}

function buildBatchReplacementPrompt(
  allLevels: unknown,
  targetLevels: unknown,
  requestedTheme: string,
  requestedThemeCn: string,
  diversityMode: string
) {
  const compactAllLevels = Array.isArray(allLevels)
    ? allLevels.map((level: any) => ({
        id: level?.id,
        theme: level?.theme,
        themeCn: level?.themeCn,
        clueTexts: Array.isArray(level?.clues) ? level.clues.map((clue: any) => clue?.text).filter(Boolean) : [],
      }))
    : [];

  const compactTargetLevels = Array.isArray(targetLevels)
    ? targetLevels.map((level: any) => ({
        id: level?.id,
        theme: level?.theme,
        themeCn: level?.themeCn,
        difficulty: level?.difficulty,
        columns: level?.columns,
        rows: level?.rows,
        choices: level?.choices,
        solutions: level?.solutions,
        initialRevealedCells: level?.initialRevealedCells,
        clues: Array.isArray(level?.clues) ? level.clues.map((clue: any) => ({ id: clue?.id, text: clue?.text, isInitial: clue?.isInitial })) : [],
        specialCells: level?.specialCells,
      }))
    : [];

  return `You are a batch puzzle adaptation assistant.
Study the clue style, direct clues, indirect clues, multi-clue inference patterns, pacing, and wording habits across ALL imported levels.
Then rebuild the selected levels only into a new target theme.

TARGET THEME KEY: ${requestedTheme || "auto-generate"}
TARGET THEME NAME: ${requestedThemeCn || "auto-generate"}
DIVERSITY MODE: ${diversityMode || "high"}

ALL LEVEL CLUE CORPUS:
${JSON.stringify(compactAllLevels, null, 2)}

TARGET LEVELS TO REBUILD:
${JSON.stringify(compactTargetLevels, null, 2)}

Requirements:
1. Re-theme the selected levels into the new target theme.
2. Keep each rebuilt level's grid size, special mechanisms, clue unlock logic, clue count, and difficulty profile aligned with its original counterpart.
3. Learn wording style from all imported levels, but prioritize learning style and clue structure rather than reusing the same kinds of entities, attributes, or answer vocabularies.
4. The rebuilt levels must remain solvable.
5. Preserve each original counterpart's logical mapping structure.
6. Preserve and return every original initial revealed cell exactly as a true pre-filled known answer in the rebuilt level.
7. For splitCells, each answer is one independent answer value, and the same cell simply holds two answers. Do not reinterpret one answer as having two attributes.
8. Clue unlocking and clue completion timing must remain logically valid: hidden clues should unlock only when their prerequisite linkedCells are satisfied, and clues should not appear completed before their own clearCondition is truly met.
9. Prefer new themes that are richer and more varied than the source corpus. If the user did not provide enough themes, invent suitable new themes yourself.
10. Increase domain distance from the original level as diversity mode rises:
   - balanced: keep strong readability, but avoid obvious one-to-one semantic copies.
   - high: noticeably change theme domain, entity selection, row category framing, and answer vocabulary.
   - max: push for cross-domain re-theming and highly distinct entity/category choices, while still keeping clue style and logic structure.
11. Avoid reusing the source level's element families where possible. Example: do not turn one restaurant puzzle into another food-ordering puzzle unless diversity mode is balanced and there is a strong reason.
12. Keep clue sentence rhythm, directness, density, and inference layering close to the learned corpus.
13. Return full rebuilt level objects.

Return only JSON with this structure:
{
  "levels": [
    {
      "id": 1,
      "difficulty": "Easy",
      "theme": "new_theme",
      "themeCn": "新主题",
      "columns": [{ "id": "A", "name": "ColumnName" }],
      "rows": [{ "id": "row1", "name": "RowName" }],
      "choices": { "row1": ["val1", "val2"] },
      "solutions": { "A": { "row1": "val1" } },
      "initialRevealedCells": { "A": { "row1": "val1" } },
      "specialCells": { "linkedGroups": [], "splitCells": [], "lockedCells": [] },
      "clues": [
        {
          "id": 1,
          "text": "Clue text",
          "isInitial": true,
          "linkedCells": [{ "colId": "A", "rowId": "row1", "value": "val1" }],
          "clearCondition": { "cells": [{ "colId": "A", "rowId": "row1", "value": "val1" }] }
        }
      ]
    }
  ]
}`;
}

function buildTranslateLevelPrompt(levelData: unknown, targetLanguage: "zh" | "en") {
  return `You are a puzzle localization assistant.
Translate the following logic-grid puzzle into ${targetLanguage === "en" ? "natural English" : "natural Chinese"}.

Requirements:
1. Keep ids, grid structure, clue logic, linkedCells, clearCondition, specialCells, and solutions unchanged.
2. Translate only human-readable text fields: theme, themeCn, column names, row names, choice strings, visible clue text.
3. Preserve puzzle solvability and wording intent.
4. Return full JSON for the translated level.

LEVEL DATA:
${JSON.stringify(levelData, null, 2)}

Return only JSON.`;
}

async function invokeOpenAICompatible(config: RuntimeApiConfig, prompt: string) {
  if (!config.apiKey) {
    throw new Error("OpenAI-compatible API key is required.");
  }

  if (!config.apiBaseUrl) {
    throw new Error("OpenAI-compatible API base URL is required.");
  }

  const response = await fetch(buildUrl(config.apiBaseUrl, config.apiPath || "/chat/completions"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.textModel,
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content: "You are a precise parser. Return valid JSON only.",
        },
        {
          role: "user",
          content: prompt,
        },
      ],
    }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((payload as Record<string, any>)?.error?.message || (payload as Record<string, any>)?.message || "OpenAI-compatible request failed.");
  }

  const content = payload?.choices?.[0]?.message?.content;
  const normalizedContent = Array.isArray(content)
    ? content.map((part: any) => part?.text || "").join("\n")
    : typeof content === "string"
    ? content
    : "";

  if (!normalizedContent) {
    throw new Error("OpenAI-compatible response did not include message content.");
  }

  return extractJsonObject(normalizedContent);
}

async function invokeGeminiOfficial(config: RuntimeApiConfig, prompt: string) {
  if (!config.apiKey) {
    throw new Error("Gemini API key is not configured.");
  }

  const ai = new GoogleGenAI({
    apiKey: config.apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });

  const response = await ai.models.generateContent({
    model: config.textModel,
    contents: [{ text: prompt }],
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          difficulty: { type: Type.STRING },
          theme: { type: Type.STRING },
          themeCn: { type: Type.STRING },
          columns: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { id: { type: Type.STRING }, name: { type: Type.STRING } }, required: ["id", "name"] } },
          rows: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { id: { type: Type.STRING }, name: { type: Type.STRING } }, required: ["id", "name"] } },
          choices: { type: Type.OBJECT },
          solutions: { type: Type.OBJECT },
          initialRevealedCells: { type: Type.OBJECT },
          clues: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.INTEGER },
                text: { type: Type.STRING },
                isInitial: { type: Type.BOOLEAN },
                linkedCells: {
                  type: Type.ARRAY,
                  items: { type: Type.OBJECT, properties: { colId: { type: Type.STRING }, rowId: { type: Type.STRING }, value: { type: Type.STRING } }, required: ["colId", "rowId", "value"] }
                },
                clearCondition: {
                  type: Type.OBJECT,
                  properties: {
                    cells: {
                      type: Type.ARRAY,
                      items: { type: Type.OBJECT, properties: { colId: { type: Type.STRING }, rowId: { type: Type.STRING }, value: { type: Type.STRING } }, required: ["colId", "rowId", "value"] }
                    }
                  },
                  required: ["cells"]
                }
              },
              required: ["id", "text", "isInitial", "linkedCells", "clearCondition"]
            }
          }
        },
        required: ["difficulty", "theme", "themeCn", "columns", "rows", "choices", "solutions", "clues"]
      }
    }
  });

  return JSON.parse(response.text?.trim() || "{}");
}

async function invokeGeminiOfficialJson(config: RuntimeApiConfig, prompt: string) {
  if (!config.apiKey) {
    throw new Error("Gemini API key is not configured.");
  }

  const ai = new GoogleGenAI({
    apiKey: config.apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });

  const response = await ai.models.generateContent({
    model: config.textModel,
    contents: [{ text: prompt }],
    config: {
      responseMimeType: "application/json",
    },
  });

  return JSON.parse(response.text?.trim() || "{}");
}

async function invokeGeminiNative(config: RuntimeApiConfig, prompt: string) {
  if (!config.apiKey) {
    throw new Error("Gemini native API key is required.");
  }

  const baseUrl = config.apiBaseUrl || "https://generativelanguage.googleapis.com/v1beta";
  const response = await fetch(`${normalizeBaseUrl(baseUrl)}/models/${encodeURIComponent(config.textModel)}:generateContent?key=${encodeURIComponent(config.apiKey)}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: "application/json",
      },
    }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((payload as Record<string, any>)?.error?.message || (payload as Record<string, any>)?.message || "Gemini native request failed.");
  }

  const text = payload?.candidates?.[0]?.content?.parts?.map((part: any) => part?.text || "").join("\n") || "";
  if (!text) {
    throw new Error("Gemini native response did not include text.");
  }

  return extractJsonObject(text);
}

async function analyzeLevelWithProvider(config: RuntimeApiConfig, tableText: string) {
  const prompt = buildAnalyzePrompt(tableText);

  if (config.provider === "openai-compatible") {
    return invokeOpenAICompatible(config, prompt);
  }

  if (config.provider === "gemini-native") {
    return invokeGeminiNative(config, prompt);
  }

  return invokeGeminiOfficialJson(config, prompt);
}

async function generateReplacementMapWithProvider(
  config: RuntimeApiConfig,
  levelData: unknown,
  requestedTheme: string,
  requestedThemeCn: string
) {
  const prompt = buildReplacementPrompt(levelData, requestedTheme, requestedThemeCn);

  if (config.provider === "openai-compatible") {
    return invokeOpenAICompatible(config, prompt);
  }

  if (config.provider === "gemini-native") {
    return invokeGeminiNative(config, prompt);
  }

  return invokeGeminiOfficialJson(config, prompt);
}

async function generateBatchReplacementLevelsWithProvider(
  config: RuntimeApiConfig,
  allLevels: unknown,
  targetLevels: unknown,
  requestedTheme: string,
  requestedThemeCn: string,
  diversityMode: string
) {
  const prompt = buildBatchReplacementPrompt(allLevels, targetLevels, requestedTheme, requestedThemeCn, diversityMode);

  if (config.provider === "openai-compatible") {
    return invokeOpenAICompatible(config, prompt);
  }

  if (config.provider === "gemini-native") {
    return invokeGeminiNative(config, prompt);
  }

  return invokeGeminiOfficialJson(config, prompt);
}

async function translateLevelWithProvider(
  config: RuntimeApiConfig,
  levelData: unknown,
  targetLanguage: "zh" | "en"
) {
  const prompt = buildTranslateLevelPrompt(levelData, targetLanguage);

  if (config.provider === "openai-compatible") {
    return invokeOpenAICompatible(config, prompt);
  }

  if (config.provider === "gemini-native") {
    return invokeGeminiNative(config, prompt);
  }

  return invokeGeminiOfficialJson(config, prompt);
}

async function testProviderConnection(config: RuntimeApiConfig) {
  const prompt = "Reply with a JSON object: {\"status\":\"ok\"}. Return JSON only.";

  if (config.provider === "openai-compatible") {
    await invokeOpenAICompatible(config, prompt);
    return;
  }

  if (config.provider === "gemini-native") {
    await invokeGeminiNative(config, prompt);
    return;
  }

  await invokeGeminiOfficial(config, prompt);
}

export async function createApp() {
  const app = express();

  const isCellAssignment = (value: unknown): value is { colId: string; rowId: string; value: string } => {
    return (
      isRecord(value) &&
      typeof value.colId === "string" &&
      typeof value.rowId === "string" &&
      typeof value.value === "string"
    );
  };

  const isParsedLevelPayload = (value: unknown): boolean => {
    if (!isRecord(value)) {
      return false;
    }

    if (
      typeof value.difficulty !== "string" ||
      typeof value.theme !== "string" ||
      typeof value.themeCn !== "string" ||
      !Array.isArray(value.columns) ||
      !Array.isArray(value.rows) ||
      !isRecord(value.choices) ||
      !isRecord(value.solutions) ||
      !Array.isArray(value.clues)
    ) {
      return false;
    }

    return value.columns.every((column) => isRecord(column) && typeof column.id === "string" && typeof column.name === "string") &&
      value.rows.every((row) => isRecord(row) && typeof row.id === "string" && typeof row.name === "string") &&
      Object.values(value.choices).every((choices) => Array.isArray(choices) && choices.every((choice) => typeof choice === "string")) &&
      Object.values(value.solutions).every((solution) =>
        isRecord(solution) && Object.values(solution).every((cellValue) => typeof cellValue === "string")
      ) &&
      value.clues.every((clue) =>
        isRecord(clue) &&
        typeof clue.id === "number" &&
        typeof clue.text === "string" &&
        typeof clue.isInitial === "boolean" &&
        Array.isArray(clue.linkedCells) &&
        clue.linkedCells.every(isCellAssignment) &&
        isRecord(clue.clearCondition) &&
        Array.isArray(clue.clearCondition.cells) &&
        clue.clearCondition.cells.every(isCellAssignment)
      );
  };

  // Parse JSON payloads with a larger limit for Excel-derived prompts
  app.use(express.json({ limit: "20mb" }));
  app.use(express.urlencoded({ extended: true, limit: "20mb" }));

  // API router
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", time: new Date().toISOString() });
  });

  app.post("/api/test-connection", async (req, res) => {
    const config = resolveRuntimeApiConfig(req.body?.runtimeConfig);

    try {
      await testProviderConnection(config);
      res.json({
        status: "ok",
        message: `连接成功：${config.provider} / ${config.textModel}`,
      });
    } catch (err: any) {
      res.status(400).json({
        error: "API_CONNECTION_FAILED",
        message: err?.message || "API connection test failed.",
      });
    }
  });

  app.post("/api/generate-replacements", async (req, res) => {
    const config = resolveRuntimeApiConfig(req.body?.runtimeConfig);
    const levelData = req.body?.levelData;
    const requestedTheme = typeof req.body?.requestedTheme === "string" ? req.body.requestedTheme : "";
    const requestedThemeCn = typeof req.body?.requestedThemeCn === "string" ? req.body.requestedThemeCn : "";

    if (!isRecord(levelData)) {
      return res.status(400).json({
        error: "LEVEL_DATA_MISSING",
        message: "Base level data is required for replacement generation.",
      });
    }

    if (!config.apiKey) {
      return res.status(400).json({
        error: "API_KEY_MISSING",
        message: "API key is not configured. Please fill the API Settings workspace before generating replacements.",
      });
    }

    try {
      const generated = await generateReplacementMapWithProvider(config, levelData, requestedTheme, requestedThemeCn);
      const hasCandidates =
        isRecord(generated) &&
        Array.isArray(generated.candidates) &&
        generated.candidates.every(
          (candidate) =>
            isRecord(candidate) &&
            typeof candidate.theme === "string" &&
            typeof candidate.themeCn === "string" &&
            Array.isArray(candidate.replacements)
        );

      const normalizedGenerated = hasCandidates
        ? generated
        : isRecord(generated) && Array.isArray(generated.replacements)
        ? {
            candidates: [
              {
                theme: typeof generated.theme === "string" ? generated.theme : requestedTheme || "generated_theme",
                themeCn: typeof generated.themeCn === "string" ? generated.themeCn : requestedThemeCn || "生成主题",
                replacements: generated.replacements,
              },
            ],
          }
        : null;

      if (!normalizedGenerated) {
        return res.status(502).json({
          error: "INVALID_REPLACEMENT_PAYLOAD",
          message: "AI returned an invalid replacement mapping.",
        });
      }

      return res.json(normalizedGenerated);
    } catch (err: any) {
      console.error("Replacement generation failed:", err);
      return res.status(500).json({
        error: "REPLACEMENT_GENERATION_FAILED",
        message: err?.message || "Failed to generate replacement content.",
      });
    }
  });

  app.post("/api/generate-batch-replacements", async (req, res) => {
    const config = resolveRuntimeApiConfig(req.body?.runtimeConfig);
    const allLevels = req.body?.allLevels;
    const targetLevels = req.body?.targetLevels;
    const requestedTheme = typeof req.body?.requestedTheme === "string" ? req.body.requestedTheme : "";
    const requestedThemeCn = typeof req.body?.requestedThemeCn === "string" ? req.body.requestedThemeCn : "";
    const diversityMode = typeof req.body?.diversityMode === "string" ? req.body.diversityMode : "high";

    if (!Array.isArray(allLevels) || !Array.isArray(targetLevels) || !targetLevels.length) {
      return res.status(400).json({
        error: "TARGET_LEVELS_MISSING",
        message: "All levels and selected target levels are required for batch generation.",
      });
    }

    if (!config.apiKey) {
      return res.status(400).json({
        error: "API_KEY_MISSING",
        message: "API key is not configured. Please fill the API Settings workspace before batch generation.",
      });
    }

    try {
      const generated = await generateBatchReplacementLevelsWithProvider(
        config,
        allLevels,
        targetLevels,
        requestedTheme,
        requestedThemeCn,
        diversityMode
      );

      if (!isRecord(generated) || !Array.isArray(generated.levels)) {
        return res.status(502).json({
          error: "INVALID_BATCH_REPLACEMENT_PAYLOAD",
          message: "AI returned an invalid batch replacement result.",
        });
      }

      return res.json(generated);
    } catch (err: any) {
      console.error("Batch replacement generation failed:", err);
      return res.status(500).json({
        error: "BATCH_REPLACEMENT_FAILED",
        message: err?.message || "Failed to generate batch replacement levels.",
      });
    }
  });

  app.post("/api/translate-level", async (req, res) => {
    const config = resolveRuntimeApiConfig(req.body?.runtimeConfig);
    const levelData = req.body?.levelData;
    const targetLanguage = req.body?.targetLanguage === "en" ? "en" : "zh";

    if (!isRecord(levelData)) {
      return res.status(400).json({
        error: "LEVEL_DATA_MISSING",
        message: "Level data is required for translation.",
      });
    }

    if (!config.apiKey) {
      return res.status(400).json({
        error: "API_KEY_MISSING",
        message: "API key is not configured. Please fill the API Settings workspace before translating levels.",
      });
    }

    try {
      const translated = await translateLevelWithProvider(config, levelData, targetLanguage);
      if (!isParsedLevelPayload(translated)) {
        return res.status(502).json({
          error: "INVALID_TRANSLATION_PAYLOAD",
          message: "AI returned an invalid translated level payload.",
        });
      }

      return res.json(translated);
    } catch (err: any) {
      console.error("Level translation failed:", err);
      return res.status(500).json({
        error: "LEVEL_TRANSLATION_FAILED",
        message: err?.message || "Failed to translate level.",
      });
    }
  });

  // Level parser route using Gemini
  app.post("/api/analyze-level", async (req, res) => {
    const { tableText, runtimeConfig } = req.body;

    if (!tableText || typeof tableText !== "string" || tableText.trim() === "") {
      return res.status(400).json({ error: "No table text content provided." });
    }

    const config = resolveRuntimeApiConfig(runtimeConfig);
    if (!config.apiKey) {
      return res.status(400).json({
        error: "API_KEY_MISSING",
        message: "API key is not configured. Please fill the API Settings workspace before importing a level."
      });
    }

    try {
      const parsedJson = await analyzeLevelWithProvider(config, tableText);
      if (!isParsedLevelPayload(parsedJson)) {
        return res.status(502).json({
          error: "INVALID_LEVEL_PAYLOAD",
          message: "Gemini returned an incomplete level structure. Please refine the table content and try again."
        });
      }

      res.json(parsedJson);
    } catch (err: any) {
      console.error("Gemini API parsing failed:", err);
      res.status(500).json({
        error: "GEMINI_API_FAILED",
        message: err?.message || "Internal server error occurred while invoking Gemini LLM."
      });
    }
  });

  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err?.type === "entity.too.large" || err?.status === 413) {
      return res.status(413).json({
        error: "PAYLOAD_TOO_LARGE",
        message: "上传内容太大，请缩小 Excel 文件内容，或只保留一个工作表后再导入。",
      });
    }

    return next(err);
  });

  // Serve static assets or bundle in dev vs production
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    // In Express v4, we can map dist path statically
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  return app;
}

export default async function handler(req: express.Request, res: express.Response) {
  const app = await createApp();
  return app(req, res);
}
