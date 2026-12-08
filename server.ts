import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '16mb' }));

  const wasmDir = path.resolve(
    __dirname,
    'node_modules/@mlightcad/libredwg-web/wasm'
  );
  if (fs.existsSync(wasmDir)) {
    app.use(
      '/wasm',
      express.static(wasmDir, {
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.wasm')) {
            res.setHeader('Content-Type', 'application/wasm');
          }
        },
      })
    );
  }

  app.post('/api/ai/analyze-blueprint', async (req, res) => {
    try {
      const {
        imageBase64,
        mimeType,
        pdfTextHints,
        vectorCandidates,
        language,
      } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        pdfTextHints?: Array<{ text: string; x: number; y: number }>;
        vectorCandidates?: Array<{
          p1: { x: number; y: number };
          p2: { x: number; y: number };
          lengthNorm: number;
        }>;
        language?: 'ar' | 'en';
      };

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'Missing blueprint imageBase64 payload.' });
        return;
      }

      const ai = getAiClient();
      const targetLang = language === 'ar' ? 'Arabic' : 'English';

      const hintsSnippet =
        Array.isArray(pdfTextHints) && pdfTextHints.length > 0
          ? `\nExtracted PDF dimension text labels (normalized 0..1): ${JSON.stringify(
              pdfTextHints.slice(0, 50)
            )}`
          : '';

      const vectorsSnippet =
        Array.isArray(vectorCandidates) && vectorCandidates.length > 0
          ? `\nLongest extracted PDF vector line segments (normalized 0..1): ${JSON.stringify(
              vectorCandidates.slice(0, 35)
            )}`
          : '';

      const prompt = `Analyze this technical blueprint, architectural floorplan, or engineering drawing/photo.
Your goal is to help an engineer calibrate the drawing scale and extract key measurements with high coordinate precision.
All returned point coordinates (x, y) MUST be normalized in [0.0, 1.0] relative to image width (left=0, right=1) and height (top=0, bottom=1).
If extracted PDF vector segments are provided below, prefer snapping your returned p1 and p2 coordinates directly onto the matching vector line endpoints!

Tasks:
1. Identify up to 3 best scale calibration reference line candidates ("suggestedScales"): look for a drawn scale bar, a labeled reference wall/baseplate/span, or any clearly dimensioned straight edge with a known physical length (e.g., "5.00 m", "1.00 m", "240 mm", "100 cm", "10 ft"). Return exact start p1(x,y) and end p2(x,y) endpoints of that line, numeric length (> 0), unit (strictly one of "mm","cm","m","in","ft"), confidence (0..1), and a short descriptive label in ${targetLang}.
2. Identify up to 8 notable straight dimension spans or labeled walls/edges ("detectedDimensions") with p1, p2, numericValue, unit, and label in ${targetLang}.
3. Write a concise 1-sentence summary of the drawing in ${targetLang}.${hintsSnippet}${vectorsSnippet}`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: mimeType || 'image/jpeg',
                data: imageBase64,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              suggestedScales: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    p1: {
                      type: Type.OBJECT,
                      properties: {
                        x: { type: Type.NUMBER },
                        y: { type: Type.NUMBER },
                      },
                      required: ['x', 'y'],
                    },
                    p2: {
                      type: Type.OBJECT,
                      properties: {
                        x: { type: Type.NUMBER },
                        y: { type: Type.NUMBER },
                      },
                      required: ['x', 'y'],
                    },
                    length: { type: Type.NUMBER },
                    unit: { type: Type.STRING },
                    confidence: { type: Type.NUMBER },
                  },
                  required: ['label', 'p1', 'p2', 'length', 'unit', 'confidence'],
                },
              },
              detectedDimensions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    p1: {
                      type: Type.OBJECT,
                      properties: {
                        x: { type: Type.NUMBER },
                        y: { type: Type.NUMBER },
                      },
                      required: ['x', 'y'],
                    },
                    p2: {
                      type: Type.OBJECT,
                      properties: {
                        x: { type: Type.NUMBER },
                        y: { type: Type.NUMBER },
                      },
                      required: ['x', 'y'],
                    },
                    numericValue: { type: Type.NUMBER },
                    unit: { type: Type.STRING },
                  },
                  required: ['label', 'p1', 'p2', 'numericValue', 'unit'],
                },
              },
            },
            required: ['summary', 'suggestedScales', 'detectedDimensions'],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unexpected server error analyzing blueprint.';
      const statusCode =
        message.includes('GEMINI_API_KEY') || message.includes('API_KEY') ? 500 : 502;
      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/ai/read-callout-tag', async (req, res) => {
    try {
      const {
        imageBase64,
        mimeType,
        language,
        contextHint,
        isBoxSelection,
        textMode,
      } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        language?: 'ar' | 'en';
        contextHint?: string;
        isBoxSelection?: boolean;
        textMode?: 'HVAC' | 'GENERAL';
      };

      const isGeneralTextMode = textMode === 'GENERAL';

      if (!imageBase64 || typeof imageBase64 !== 'string' || imageBase64.length > 6_000_000) {
        res.status(400).json({ error: 'Invalid or missing callout image payload.' });
        return;
      }

      const safeMime =
        mimeType === 'image/png' || mimeType === 'image/webp' ? mimeType : 'image/jpeg';

      const ai = getAiClient();
      const targetLang = language === 'ar' ? 'Arabic' : 'English';
      const safeHint =
        typeof contextHint === 'string' && contextHint.trim()
          ? `\nContext near selection: ${contextHint.trim().slice(0, 120)}`
          : '';

      const focusInstruction = isGeneralTextMode
        ? isBoxSelection
          ? 'A bright cyan rectangle is drawn on this image (outside areas are dimmed/masked). Read ONLY the drawing text, label, duct ID, room name, note, or tag located STRICTLY INSIDE that unmasked cyan rectangle. Completely ignore all text outside or dimmed around the border.'
          : 'Read ONLY the single blueprint label, tag, duct ID, room name, or annotation directly at the bright cyan crosshair/circle reticle center (ignore unrelated neighboring text elsewhere in the image).'
        : isBoxSelection
          ? 'A bright cyan rectangle is drawn on this image (outside areas are dimmed/masked). Read ONLY the HVAC mechanical duct callout / size / elevation / airflow text located STRICTLY INSIDE that unmasked cyan rectangle. Completely ignore all other callouts, duct sizes, and numbers outside the cyan rectangle.'
          : 'Read ONLY the single HVAC mechanical duct callout / annotation tag directly at the bright cyan crosshair/circle reticle center (ignore neighboring callouts elsewhere in the image).';

      const foundRule = isGeneralTextMode
        ? '- "found": true if ANY readable text, code, number, label, room name, or engineering callout exists inside the target area (e.g. "duct 30830", "DESIGN LAB", "600x400"); false only if empty/unreadable.'
        : '- "found": true if a readable HVAC duct size, elevation, airflow CFM, or unit/duct tag exists inside the target area; false otherwise.';

      const prompt = `${focusInstruction}
Extract any text or engineering parameters shown in the target area:
${foundRule}
- "shape": "RECTANGULAR" (W x H), "ROUND" (ØD or D dia), "FLEX", or "" if unknown.
- "widthMm" & "heightMm": integer millimeters for rectangular duct (0 if unknown). Convert inches/cm if needed or read mm directly.
- "diameterMm": integer millimeters for round/flex duct (0 if unknown).
- "elevationMm": signed integer millimeters relative to floor/datum (e.g. "BOD +3.20m" -> 3200, "BOD LVL +3200" -> 3200, "INV LVL +2950" -> 2950, "ILVL +2950" -> 2950, "BOE +3100" -> 3100, "FLL +3.00m" -> 3000, "EL +2850" -> 2850, "CL -450" -> -450; 0 only if explicitly zero).
- "hasElevation": boolean true only if an elevation value was actually read in the text.
- "elevationRef": "BOP" (for BOD, B.O.D, BOD LVL, BOP, B.O.P, BOE, B.O.E, BOC, BOT, BOS, UND, SOFFIT, INV, INVERT, INV LVL, INVERT LVL, ILVL, I.LVL, IL, I.L.), "TOP" (for TOP, TOD, TOS, TOF, TOC), "CL" (for FLL, FFL, SFL, CL, EL, ELEV, LVL, FL), or "" if unspecified.
- "cfm": integer airflow in CFM (0 if not shown; convert L/s or LPS by * 2.11888; convert CMH or m3/h by * 0.58858; convert m3/s or CMS by * 2118.88; if labeled "FLOW 1200" or "Q=1200" with no unit, treat as CFM unless L/s).
- "lps": integer airflow in L/s (liters per second) if shown as L/s, LPS, LS, or L/sec (convert CFM * 0.47195 or 0 if not shown).
- "system": "SUPPLY", "RETURN", "EXHAUST", "FRESH", "FLEX", "MAIN_DUCT", or "" if unclear.
- "name": equipment/zone/trunk label like "AHU-1 SA" or "VAV-03" in original code or concise ${targetLang} ("" if none).
- "rawText": exact combined text string read inside the target area (e.g. "duct 30830" or "600x400 / BOD LVL +3.20m / 850 L/s").${safeHint}`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: safeMime,
                data: imageBase64,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              found: { type: Type.BOOLEAN },
              shape: { type: Type.STRING },
              widthMm: { type: Type.INTEGER },
              heightMm: { type: Type.INTEGER },
              diameterMm: { type: Type.INTEGER },
              hasElevation: { type: Type.BOOLEAN },
              elevationMm: { type: Type.INTEGER },
              elevationRef: { type: Type.STRING },
              cfm: { type: Type.INTEGER },
              lps: { type: Type.INTEGER },
              system: { type: Type.STRING },
              name: { type: Type.STRING },
              rawText: { type: Type.STRING },
            },
            required: ['found', 'rawText'],
          },
        },
      });

      const rawJson = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      const validShapes = new Set(['RECTANGULAR', 'ROUND', 'FLEX']);
      const validElevRefs = new Set(['BOP', 'TOP', 'CL']);
      const validSystems = new Set([
        'SUPPLY',
        'RETURN',
        'EXHAUST',
        'FRESH',
        'FLEX',
        'MAIN_DUCT',
        'OTHER',
      ]);

      let shapeStr = typeof parsed.shape === 'string' ? parsed.shape.toUpperCase() : '';
      let elevRefStr =
        typeof parsed.elevationRef === 'string' ? parsed.elevationRef.toUpperCase() : '';
      let sysStr = typeof parsed.system === 'string' ? parsed.system.toUpperCase() : '';

      let widthMm =
        typeof parsed.widthMm === 'number' && parsed.widthMm >= 50 && parsed.widthMm <= 5000
          ? Math.round(parsed.widthMm)
          : undefined;
      let heightMm =
        typeof parsed.heightMm === 'number' && parsed.heightMm >= 50 && parsed.heightMm <= 5000
          ? Math.round(parsed.heightMm)
          : undefined;
      let diameterMm =
        typeof parsed.diameterMm === 'number' && parsed.diameterMm >= 50 && parsed.diameterMm <= 5000
          ? Math.round(parsed.diameterMm)
          : undefined;
      const hasElevation = Boolean(parsed.hasElevation);
      let elevationMm =
        hasElevation &&
        typeof parsed.elevationMm === 'number' &&
        parsed.elevationMm >= -5000 &&
        parsed.elevationMm <= 30000
          ? Math.round(parsed.elevationMm)
          : undefined;
      let lps =
        typeof parsed.lps === 'number' && parsed.lps > 0 && parsed.lps <= 250000
          ? Math.round(parsed.lps)
          : undefined;
      let cfm =
        typeof parsed.cfm === 'number' && parsed.cfm > 0 && parsed.cfm <= 500000
          ? Math.round(parsed.cfm)
          : lps !== undefined
            ? Math.round(lps * 2.11888)
            : undefined;
      const name =
        typeof parsed.name === 'string' && parsed.name.trim()
          ? parsed.name.trim().slice(0, 48)
          : undefined;
      const rawText =
        typeof parsed.rawText === 'string' && parsed.rawText.trim()
          ? parsed.rawText.trim().slice(0, 200)
          : '';

      // Deterministic rawText fallback extraction in case Gemini returned text without structured ints
      if (rawText) {
        if (!widthMm && !diameterMm) {
          const rectM = rawText.match(/(\d{2,4})\s*[xX×*]\s*(\d{2,4})/);
          const diaM = rawText.match(/(?:[ØøΦφ∅]|DIA\.?)\s*(\d{2,4})|(\d{2,4})\s*(?:MM)?\s*(?:Ø|DIA|ROUND|FLEX)/i);
          if (rectM) {
            const w = Number(rectM[1]);
            const h = Number(rectM[2]);
            if (w >= 50 && w <= 5000 && h >= 50 && h <= 5000) {
              widthMm = w;
              heightMm = h;
              if (!validShapes.has(shapeStr)) shapeStr = 'RECTANGULAR';
            }
          } else if (diaM) {
            const d = Number(diaM[1] || diaM[2]);
            if (d >= 50 && d <= 5000) {
              diameterMm = d;
              if (!validShapes.has(shapeStr)) shapeStr = /\bFLEX\b/i.test(rawText) ? 'FLEX' : 'ROUND';
            }
          }
        }
        if (elevationMm === undefined || elevRefStr === 'CL') {
          const elM = rawText.match(
            /(?:^|[^A-Za-z0-9])(B\.?\s*O\.?\s*D\.?|B\.?\s*O\.?\s*P\.?|B\.?\s*O\.?\s*E\.?|B\.?\s*O\.?\s*C\.?|B\.?\s*O\.?\s*T\.?|B\.?\s*O\.?\s*S\.?|SOFFIT|T\.?\s*O\.?\s*D\.?|T\.?\s*O\.?\s*P\.?|T\.?\s*O\.?\s*S\.?|TOF|TOC|I\.?\s*LVL\.?|ILVL|I\.?\s*L\.?|INV(?:ERT)?(?:\s*\.?\s*(?:LEVEL|LVL|EL(?:EV)?))?|F\.?\s*L\.?\s*L\.?|FLL|F\.?\s*F\.?\s*L\.?|FFL|SFL|SSL|C\.?\s*L\.?|ELEV|EL|LVL|FL)(?:\s+(?:LEVEL|EL|ELEV|LVL))?\s*[:=@]?\s*([+-]?\s*\d+(?:,\d{3})*(?:\.\d+)?)\s*(mm|cm|m)?(?![\d.]|\s*(?:[x×*\/]\s*\d|CFM|L\s*[\/.\\]\s*S|LPS|LS\b|CMH|M[³3]))/i
          );
          if (elM) {
            const numClean = elM[2].replace(/[\s,]+/g, '');
            const val = Number(numClean);
            const unit = (elM[3] ?? '').toLowerCase();
            if (Number.isFinite(val)) {
              if (elevationMm === undefined) {
                elevationMm = Math.round(
                  unit === 'm' || (unit === '' && numClean.includes('.') && Math.abs(val) < 40)
                    ? val * 1000
                    : unit === 'cm'
                      ? val * 10
                      : val
                );
              }
              const prefix = elM[1].toUpperCase().replace(/[\s./]+/g, '');
              const isBopPrefix = [
                'BOD', 'BOP', 'BOE', 'BOC', 'BOT', 'BOS', 'SOFFIT',
                'INV', 'INVERT', 'INVLVL', 'INVLEVEL', 'INVERTLVL', 'INVERTLEVEL', 'INVEL', 'ILVL', 'IL',
              ].includes(prefix);
              if (isBopPrefix) {
                elevRefStr = 'BOP';
              } else if (!validElevRefs.has(elevRefStr)) {
                if (['TOD', 'TOP', 'TOS', 'TOF', 'TOC'].includes(prefix)) {
                  elevRefStr = 'TOP';
                } else {
                  elevRefStr = 'CL';
                }
              }
            }
          }
        }
        if (cfm === undefined || lps === undefined) {
          const cleanedText = rawText.replace(/(\d),(?=\d{3}\b)/g, '$1');
          const cfmM = cleanedText.match(/\b(\d{2,6}(?:\.\d+)?)\s*CFM\b|\bCFM\s*[:=@]?\s*(\d{2,6}(?:\.\d+)?)\b/i);
          const lsM = cleanedText.match(/\b(\d{1,5}(?:\.\d+)?)\s*(?:L\s*[\/.\\]\s*S(?:EC)?|LPS|LS)\b/i);
          const cmhM = cleanedText.match(/\b(\d{2,6}(?:\.\d+)?)\s*(?:CMH|M[³3]\s*\/\s*HR?)\b/i);
          const flowM = cleanedText.match(/\b(?:FLOW|AIRFLOW|Q)\s*[:=@]\s*(\d{2,6}(?:\.\d+)?)\b/i);
          if (lsM) {
            const v = Math.round(Number(lsM[1]));
            if (v > 0 && v <= 250000) {
              lps = v;
              if (cfm === undefined) cfm = Math.round(v * 2.11888);
            }
          }
          if (cfm === undefined && cfmM) {
            const v = Math.round(Number(cfmM[1] || cfmM[2]));
            if (v > 0 && v <= 500000) cfm = v;
          } else if (cfm === undefined && cmhM) {
            const v = Math.round(Number(cmhM[1]) * 0.588578);
            if (v > 0 && v <= 500000) cfm = v;
          } else if (cfm === undefined && flowM) {
            const v = Math.round(Number(flowM[1]));
            if (v > 0 && v <= 500000) cfm = v;
          }
        }
        if (!validSystems.has(sysStr)) {
          if (/\b(?:SA|SAD|SUPPLY)\b/i.test(rawText)) sysStr = 'SUPPLY';
          else if (/\b(?:RA|RAD|RETURN)\b/i.test(rawText)) sysStr = 'RETURN';
          else if (/\b(?:EA|EAD|EXHAUST)\b/i.test(rawText)) sysStr = 'EXHAUST';
          else if (/\b(?:FA|FAD|OA|OSA|FRESH)\b/i.test(rawText)) sysStr = 'FRESH';
        }
      }

      const hasAnyField = Boolean(
        widthMm ||
          diameterMm ||
          elevationMm !== undefined ||
          cfm !== undefined ||
          lps !== undefined ||
          name
      );

      const foundResult = isGeneralTextMode
        ? Boolean(rawText) || hasAnyField
        : (Boolean(parsed.found) || hasAnyField) && hasAnyField;

      res.json({
        found: foundResult,
        ...(validShapes.has(shapeStr) ? { shape: shapeStr } : {}),
        ...(widthMm ? { widthMm } : {}),
        ...(heightMm ? { heightMm } : {}),
        ...(diameterMm ? { diameterMm } : {}),
        ...(elevationMm !== undefined ? { elevationMm } : {}),
        ...(validElevRefs.has(elevRefStr) ? { elevationRef: elevRefStr } : {}),
        ...(cfm !== undefined ? { cfm } : {}),
        ...(lps !== undefined ? { lps } : {}),
        ...(validSystems.has(sysStr) ? { system: sysStr } : {}),
        ...(name ? { name } : {}),
        rawText,
      });
    } catch (err: unknown) {
      let message =
        err instanceof Error ? err.message : 'Unexpected server error reading callout tag.';
      try {
        const parsedErr = JSON.parse(message) as { error?: { message?: string } };
        if (parsedErr?.error?.message) {
          message = parsedErr.error.message;
        }
      } catch {
        // Keep raw message
      }
      const statusCode =
        message.includes('GEMINI_API_KEY') || message.includes('API_KEY') ? 500 : 502;
      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/ai/select-line', async (req, res) => {
    try {
      const {
        imageBase64,
        mimeType,
        prompt,
        tapNorm,
        cropRoi,
        candidates,
        textHints,
        language,
      } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        prompt?: string;
        tapNorm?: { x: number; y: number } | null;
        cropRoi?: { x: number; y: number; w: number; h: number } | null;
        candidates?: Array<{
          candidateId: string;
          kind: string;
          sourceKind: string;
          points: Array<{ x: number; y: number }>;
          closed: boolean;
          layerName?: string;
          lengthNorm: number;
        }>;
        textHints?: Array<{ text: string; x: number; y: number }>;
        language?: 'ar' | 'en';
      };

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'Missing blueprint crop imageBase64 payload.' });
        return;
      }

      const ai = getAiClient();
      const targetLang = language === 'ar' ? 'Arabic' : 'English';
      const candSnippet =
        Array.isArray(candidates) && candidates.length > 0
          ? JSON.stringify(candidates.slice(0, 32))
          : '[]';
      const hintsSnippet =
        Array.isArray(textHints) && textHints.length > 0
          ? `\nNearby text labels (full-sheet normalized 0..1): ${JSON.stringify(
              textHints.slice(0, 24)
            )}`
          : '';
      const tapInfo = tapNorm
        ? `User tapped at full-sheet normalized point (${tapNorm.x.toFixed(4)}, ${tapNorm.y.toFixed(4)}) marked with a cyan crosshair reticle inside the cropped image.`
        : 'User did not tap a single point; select across the full visible view based on the prompt.';
      const roiInfo = cropRoi
        ? `The provided image is a zoomed crop covering normalized box x=[${cropRoi.x.toFixed(4)}..${(cropRoi.x + cropRoi.w).toFixed(4)}], y=[${cropRoi.y.toFixed(4)}..${(cropRoi.y + cropRoi.h).toFixed(4)}].`
        : 'The provided image covers normalized coordinates [0..1] x [0..1].';
      const userIntent = prompt?.trim()
        ? `Engineer prompt: "${prompt.trim()}"`
        : 'Engineer wants the primary architectural/MEP line, wall edge, polyline, or closed room boundary right under or closest to the tapped area.';

      const instruction = `You are a precision CAD, HVAC & architectural blueprint recognition assistant.
${roiInfo}
${tapInfo}
${userIntent}

Below are exact vector & synthesized geometry candidates extracted from the blueprint (coordinates in full-sheet normalized [0..1], with layer names & synthesized [Duct Centerline] / [Chain] / [Closed Loop] hints if available):
${candSnippet}${hintsSnippet}

Instructions:
1. First inspect the image visually around the tapped/target region to understand the full real feature (a continuous duct centerline, an L-shaped run, a closed room/equipment polygon, a wall edge, or a circular diffuser/pipe).
2. If one of the candidates above matches that full feature (prefer synthesized [Duct Centerline], [Chain], or [Closed Loop] over tiny single fragments when appropriate), return its exact "candidateId" as "matchedCandidateId" and up to 3 runner-up IDs in "alternativeCandidateIds".
3. If NO candidate covers the full visible feature (e.g., raster PDF, scanned blueprint, or fragmented drawing), return "matchedCandidateId": "" and trace the exact corner-to-corner geometry in full-sheet normalized [0..1] coordinates using "fallbackPoints" (2..16 vertices), "fallbackClosed" (true for closed polygons/rooms/equipment boxes, false for open lines/centerlines), and "detectedKind" ("SEGMENT" | "POLYLINE" | "POLYGON" | "CIRCLE" | "CENTERLINE").
4. Explain briefly what geometry was recognized in ${targetLang} ("reason"), and set "confidence" in [0..1].`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: mimeType || 'image/jpeg',
                data: imageBase64,
              },
            },
            { text: instruction },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              matchedCandidateId: { type: Type.STRING },
              detectedKind: { type: Type.STRING },
              reason: { type: Type.STRING },
              confidence: { type: Type.NUMBER },
              alternativeCandidateIds: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              fallbackClosed: { type: Type.BOOLEAN },
              fallbackPoints: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    x: { type: Type.NUMBER },
                    y: { type: Type.NUMBER },
                  },
                  required: ['x', 'y'],
                },
              },
              fallbackP1: {
                type: Type.OBJECT,
                properties: {
                  x: { type: Type.NUMBER },
                  y: { type: Type.NUMBER },
                },
                required: ['x', 'y'],
              },
              fallbackP2: {
                type: Type.OBJECT,
                properties: {
                  x: { type: Type.NUMBER },
                  y: { type: Type.NUMBER },
                },
                required: ['x', 'y'],
              },
            },
            required: ['matchedCandidateId', 'reason', 'confidence', 'alternativeCandidateIds'],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unexpected server error selecting line with AI.';
      const statusCode =
        message.includes('GEMINI_API_KEY') || message.includes('API_KEY') ? 500 : 502;
      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/ai/verify-trace-path', async (req, res) => {
    try {
      const {
        imageBase64,
        mimeType,
        tapNorm,
        cropRoi,
        seedSegment,
        hypotheses,
        textHints,
        language,
      } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        tapNorm?: { x: number; y: number } | null;
        cropRoi?: { x: number; y: number; w: number; h: number } | null;
        seedSegment?: {
          p1: { x: number; y: number };
          p2: { x: number; y: number };
        };
        hypotheses?: Array<{
          id: string;
          label: string;
          closed: boolean;
          points: Array<{ x: number; y: number }>;
          bridgedGaps: Array<{
            p1: { x: number; y: number };
            p2: { x: number; y: number };
          }>;
          matchedSegmentsCount: number;
          score: number;
        }>;
        textHints?: Array<{ text: string; x: number; y: number }>;
        language?: 'ar' | 'en';
      };

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'Missing blueprint crop imageBase64 payload.' });
        return;
      }

      if (!Array.isArray(hypotheses) || hypotheses.length === 0) {
        res.status(400).json({ error: 'Missing trace path hypotheses to verify.' });
        return;
      }

      const ai = getAiClient();
      const targetLang = language === 'ar' ? 'Arabic' : 'English';
      const roiInfo = cropRoi
        ? `This image is a zoomed crop covering normalized box x=[${cropRoi.x.toFixed(4)}..${(cropRoi.x + cropRoi.w).toFixed(4)}], y=[${cropRoi.y.toFixed(4)}..${(cropRoi.y + cropRoi.h).toFixed(4)}].`
        : 'This image covers normalized sheet coordinates [0..1] x [0..1].';
      const tapInfo = tapNorm
        ? `The user tapped at normalized (${tapNorm.x.toFixed(4)}, ${tapNorm.y.toFixed(4)}) marked with a cyan crosshair reticle.`
        : '';
      const compactHypotheses = hypotheses.slice(0, 3).map((h) => ({
        id: h.id,
        label: h.label,
        closed: h.closed,
        vertexCount: h.points.length,
        matchedSegmentsCount: h.matchedSegmentsCount,
        bridgedGapCount: h.bridgedGaps.length,
        bridgedGaps: h.bridgedGaps.slice(0, 8),
        samplePoints: h.points.slice(0, 28),
      }));
      const hintsSnippet =
        Array.isArray(textHints) && textHints.length > 0
          ? `\nNearby blueprint labels: ${JSON.stringify(textHints.slice(0, 18))}`
          : '';

      const prompt = `You are a senior architectural & MEP CAD geometry reviewer verifying a local disjointed polyline pathfinder result.
${roiInfo}
${tapInfo}
Seed segment tapped: ${JSON.stringify(seedSegment ?? null)}
Top pathfinder hypotheses rendered on the cropped blueprint (color-coded & labeled):
${JSON.stringify(compactHypotheses)}${hintsSnippet}

Instructions:
1. Inspect the underlying drawing geometry around the tapped segment, including door swings, dashed breaks, gap bridges (shown in amber dashed segments), and corners.
2. Choose the single best hypothesis ID from [${hypotheses.map((h) => `"${h.id}"`).join(', ')}] as "verifiedHypothesisId".
3. Decide whether the inferred feature is truly a closed polygon loop (room, slab, duct section, boundary) or an open wall/polyline chain via "preferClosed" (boolean).
4. Set "confidence" in [0..1] and write a short 1-sentence justification in ${targetLang} ("reason").`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: mimeType || 'image/jpeg',
                data: imageBase64,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              verifiedHypothesisId: { type: Type.STRING },
              preferClosed: { type: Type.BOOLEAN },
              confidence: { type: Type.NUMBER },
              reason: { type: Type.STRING },
            },
            required: ['verifiedHypothesisId', 'preferClosed', 'confidence', 'reason'],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unexpected server error verifying traced path.';
      const statusCode =
        message.includes('GEMINI_API_KEY') || message.includes('API_KEY') ? 500 : 502;
      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/ai/duct-takeoff', async (req, res) => {
    try {
      const {
        imageBase64,
        mimeType,
        cropRoi,
        textHints,
        vectorCenterlines,
        layerNames,
        language,
      } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        cropRoi?: { x: number; y: number; w: number; h: number } | null;
        textHints?: Array<{ text: string; x: number; y: number }>;
        vectorCenterlines?: Array<{
          p1: { x: number; y: number };
          p2: { x: number; y: number };
          widthNormIso?: number;
          layerName?: string;
        }>;
        layerNames?: string[];
        language?: 'ar' | 'en';
      };

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'Missing blueprint viewport imageBase64 payload.' });
        return;
      }

      const ai = getAiClient();
      const targetLang = language === 'ar' ? 'Arabic' : 'English';
      const roiInfo = cropRoi
        ? `The provided image is a zoomed crop covering normalized sheet coordinates x=[${cropRoi.x.toFixed(4)}..${(cropRoi.x + cropRoi.w).toFixed(4)}], y=[${cropRoi.y.toFixed(4)}..${(cropRoi.y + cropRoi.h).toFixed(4)}].`
        : 'The provided image covers normalized sheet coordinates [0..1] x [0..1].';
      const hintsSnippet =
        Array.isArray(textHints) && textHints.length > 0
          ? `\nExtracted CAD/PDF dimension & duct-size labels (normalized 0..1): ${JSON.stringify(
              textHints.slice(0, 60)
            )}`
          : '';
      const centerlinesSnippet =
        Array.isArray(vectorCenterlines) && vectorCenterlines.length > 0
          ? `\nDetected CAD double-wall centerline candidates (normalized 0..1): ${JSON.stringify(
              vectorCenterlines.slice(0, 40)
            )}`
          : '';
      const layersSnippet =
        Array.isArray(layerNames) && layerNames.length > 0
          ? `\nHVAC CAD layers present: ${layerNames.slice(0, 30).join(', ')}`
          : '';

      const prompt = `You are a senior HVAC MEP estimator and BIM/CAD quantity surveyor.
Analyze this cropped HVAC ductwork drawing to perform rapid snap takeoff for purchasing ductwork.
${roiInfo}${layersSnippet}${hintsSnippet}${centerlinesSnippet}

Instructions:
1. Identify up to 12 distinct visible HVAC duct trunk/branch runs along their exact CENTERLINE (halfway between the two parallel double walls, NOT double-counted along outer walls).
2. All coordinates in "points" MUST be in FULL-SHEET normalized [0.0..1.0] coordinates matching cropRoi. Snap points directly along detected centerlines when provided!
3. For each run:
   - "id": short unique id like "duct-1"
   - "label": concise run name in ${targetLang} including system and size if visible (e.g., "Supply Main 600x400" or "Branch Ø250")
   - "system": strictly one of "SUPPLY", "RETURN", "EXHAUST", "FRESH", "FLEX", "MAIN_DUCT", "OTHER"
   - "ductShape": strictly one of "RECTANGULAR", "ROUND", "FLEX"
   - "sizeLabel": exact dimension tag from drawing if visible (e.g., "600x400", "Ø250", "450x300") or "Unlabeled"
   - "points": ordered array of 2..12 normalized {x, y} vertices along the duct centerline
   - "fittingsCount": integer count of elbows, tees, transitions, or dampers visible on this run
   - "confidence": confidence score 0..1
4. Write a concise 1-sentence takeoff summary in ${targetLang} ("summary").`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: mimeType || 'image/jpeg',
                data: imageBase64,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              runs: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    label: { type: Type.STRING },
                    system: { type: Type.STRING },
                    ductShape: { type: Type.STRING },
                    sizeLabel: { type: Type.STRING },
                    points: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          x: { type: Type.NUMBER },
                          y: { type: Type.NUMBER },
                        },
                        required: ['x', 'y'],
                      },
                    },
                    fittingsCount: { type: Type.INTEGER },
                    confidence: { type: Type.NUMBER },
                  },
                  required: [
                    'id',
                    'label',
                    'system',
                    'ductShape',
                    'sizeLabel',
                    'points',
                    'fittingsCount',
                    'confidence',
                  ],
                },
              },
            },
            required: ['summary', 'runs'],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (err: unknown) {
      let message =
        err instanceof Error ? err.message : 'Unexpected server error performing AI duct takeoff.';
      try {
        const parsedErr = JSON.parse(message) as { error?: { message?: string } };
        if (parsedErr?.error?.message) {
          message = parsedErr.error.message;
        }
      } catch {
        // Keep raw error string when not JSON
      }
      const statusCode =
        message.includes('GEMINI_API_KEY') || message.includes('API_KEY') ? 500 : 502;
      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/ai/recognize-shapes', async (req, res) => {
    try {
      const {
        imageBase64,
        mimeType,
        cropRoi,
        textHints,
        layerNames,
        focusPrompt,
        mode,
        language,
      } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        cropRoi?: { x: number; y: number; w: number; h: number } | null;
        textHints?: Array<{ text: string; x: number; y: number }>;
        layerNames?: string[];
        focusPrompt?: string;
        mode?: 'ALL' | 'SHAPES' | 'FITTINGS';
        language?: 'ar' | 'en';
      };

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'Missing blueprint viewport imageBase64 payload.' });
        return;
      }

      const ai = getAiClient();
      const targetLang = language === 'ar' ? 'Arabic' : 'English';
      const scanMode = mode ?? 'ALL';
      const roiInfo = cropRoi
        ? `The image is a zoomed viewport covering full-sheet normalized coordinates x=[${cropRoi.x.toFixed(4)}..${(cropRoi.x + cropRoi.w).toFixed(4)}], y=[${cropRoi.y.toFixed(4)}..${(cropRoi.y + cropRoi.h).toFixed(4)}].`
        : 'The image covers normalized coordinates [0..1] x [0..1].';
      const hintsSnippet =
        Array.isArray(textHints) && textHints.length > 0
          ? `\nVisible text labels (full-sheet normalized 0..1): ${JSON.stringify(
              textHints.slice(0, 50)
            )}`
          : '';
      const layersSnippet =
        Array.isArray(layerNames) && layerNames.length > 0
          ? `\nActive CAD layers: ${layerNames.slice(0, 30).join(', ')}`
          : '';
      const userPromptSnippet = focusPrompt?.trim()
        ? `\nSpecific user focus: "${focusPrompt.trim()}"`
        : '';

      const prompt = `You are a senior architectural, structural & HVAC MEP computer-vision quantity surveyor.
Analyze this blueprint viewport carefully and extract structured measurable geometry and equipment symbols.
${roiInfo}${layersSnippet}${hintsSnippet}${userPromptSnippet}
Scan mode: ${scanMode}.

CRITICAL COORDINATE RULE:
All returned coordinates (in "points" and "center") MUST be in FULL-SHEET normalized [0.0..1.0] space mapped to the cropRoi bounds above!

Tasks:
${scanMode !== 'FITTINGS' ? `1. "shapes": Detect up to 14 distinct prominent geometric features in the view:
   - Continuous double-wall HVAC duct centerlines or trunk/branch runs (category: "DUCT", kind: "CENTERLINE", closed: false)
   - Closed rooms, zones, shafts, mechanical pads, or rectangular equipment outlines (category: "ROOM" or "EQUIPMENT", kind: "POLYGON", closed: true)
   - Major structural walls, partitions, beams, or long pipe/line segments (category: "WALL" or "PIPE", kind: "POLYLINE" or "SEGMENT", closed: false)
   - Circular columns, tanks, or round grilles (kind: "CIRCLE", closed: true, approximated with 8 perimeter points or 4 cardinal points)
   Give each item a concise descriptive "label" in ${targetLang} (including any visible duct size or room tag), 2..14 ordered "points" along its true boundary/centerline, and "confidence" (0..1).` : '1. "shapes": Return an empty array [].'}
${scanMode !== 'SHAPES' ? `2. "fittings": Detect up to 24 visible HVAC fittings, dampers, diffusers, and equipment symbols in the view:
   - "kind": strictly one of "ELBOW_90", "ELBOW_45", "TEE", "REDUCER", "END_CAP", "DAMPER", "FLEX_CONN", "DIFFUSER", "VAV_EQUIPMENT"
   - "label": short descriptive tag in ${targetLang} (e.g., "SAD 600x600", "VCD", "90° Elbow", "VAV-03")
   - "center": exact normalized {x, y} center of the symbol/fitting
   - "sizeTag": nearby duct/neck size if visible (e.g., "600x400", "Ø250") or ""
   - "confidence": 0..1` : '2. "fittings": Return an empty array [].'}
3. "summary": 1-sentence plain summary in ${targetLang} of what lines, shapes, or fittings were recognized.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: mimeType || 'image/jpeg',
                data: imageBase64,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              shapes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    label: { type: Type.STRING },
                    category: { type: Type.STRING },
                    kind: { type: Type.STRING },
                    closed: { type: Type.BOOLEAN },
                    confidence: { type: Type.NUMBER },
                    points: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          x: { type: Type.NUMBER },
                          y: { type: Type.NUMBER },
                        },
                        required: ['x', 'y'],
                      },
                    },
                  },
                  required: ['id', 'label', 'category', 'kind', 'closed', 'points', 'confidence'],
                },
              },
              fittings: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    kind: { type: Type.STRING },
                    label: { type: Type.STRING },
                    sizeTag: { type: Type.STRING },
                    confidence: { type: Type.NUMBER },
                    center: {
                      type: Type.OBJECT,
                      properties: {
                        x: { type: Type.NUMBER },
                        y: { type: Type.NUMBER },
                      },
                      required: ['x', 'y'],
                    },
                  },
                  required: ['kind', 'label', 'center', 'confidence'],
                },
              },
            },
            required: ['summary', 'shapes', 'fittings'],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (err: unknown) {
      let message =
        err instanceof Error
          ? err.message
          : 'Unexpected server error recognizing shapes and fittings.';
      try {
        const parsedErr = JSON.parse(message) as { error?: { message?: string } };
        if (parsedErr?.error?.message) {
          message = parsedErr.error.message;
        }
      } catch {
        // Keep raw message
      }
      const statusCode =
        message.includes('GEMINI_API_KEY') || message.includes('API_KEY') ? 500 : 502;
      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/ai/read-duct-run', async (req, res) => {
    try {
      const {
        imageBase64,
        mimeType,
        cropRoi,
        points,
        textHints,
        language,
        elbowRadiusMode,
        focusedSegmentIndex,
        mainLineName,
        segmentsMeta,
      } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        cropRoi?: { x: number; y: number; w: number; h: number } | null;
        points?: Array<{ x: number; y: number }>;
        textHints?: Array<{ text: string; x: number; y: number }>;
        language?: 'ar' | 'en';
        elbowRadiusMode?: 'CENTERLINE' | 'HEEL';
        focusedSegmentIndex?: number;
        mainLineName?: string;
        segmentsMeta?: Array<{ segmentIndex: number; name?: string; info?: string }>;
      };

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ error: 'Missing duct run crop imageBase64 payload.' });
        return;
      }

      const ai = getAiClient();
      const targetLang = language === 'ar' ? 'Arabic' : 'English';
      const roiInfo = cropRoi
        ? `Tight crop around user's traced duct path covering normalized box x=[${cropRoi.x.toFixed(4)}..${(cropRoi.x + cropRoi.w).toFixed(4)}], y=[${cropRoi.y.toFixed(4)}..${(cropRoi.y + cropRoi.h).toFixed(4)}].`
        : 'Normalized coordinates [0..1] x [0..1].';
      const ptsInfo = Array.isArray(points)
        ? `User's 0-based vertices drawn in amber with P1, P2, P3... badges and segment midpoint markers S1 (P1->P2), S2 (P2->P3)...: ${JSON.stringify(
            points.map((p, idx) => ({ vertexIndex: idx, label: `P${idx + 1}`, x: p.x, y: p.y }))
          )}`
        : '';
      const segmentsInfo =
        Array.isArray(points) && points.length >= 2
          ? `\nSegments (0-based segmentIndex): ${JSON.stringify(
              points.slice(0, -1).map((p, segIdx) => {
                const existing = segmentsMeta?.find((s) => s.segmentIndex === segIdx);
                return {
                  segmentIndex: segIdx,
                  label: `S${segIdx + 1}`,
                  midX: Number(((p.x + points[segIdx + 1].x) * 0.5).toFixed(4)),
                  midY: Number(((p.y + points[segIdx + 1].y) * 0.5).toFixed(4)),
                  ...(existing?.name ? { currentName: existing.name } : {}),
                  ...(existing?.info ? { currentInfo: existing.info } : {}),
                };
              })
            )}`
          : '';
      const focusInstruction =
        typeof focusedSegmentIndex === 'number' && Number.isInteger(focusedSegmentIndex) && focusedSegmentIndex >= 0
          ? `\nPRIORITY FOCUS: The user specifically clicked segment S${focusedSegmentIndex + 1} (segmentIndex: ${focusedSegmentIndex}), highlighted in bright cyan on the image. Ensure "segments" includes an accurate entry for segmentIndex ${focusedSegmentIndex} (size, shape, zone/equipment name, elevationMm, cfm, and info notes).`
          : '';
      const mainNameHint = mainLineName?.trim()
        ? `\nUser's Main Line Name: "${mainLineName.trim()}"`
        : '';
      const hintsSnippet =
        Array.isArray(textHints) && textHints.length > 0
          ? `\nText labels inside this crop: ${JSON.stringify(textHints.slice(0, 40))}`
          : '';
      const radiusPrefNote =
        elbowRadiusMode === 'HEEL'
          ? 'User prefers outer HEEL radius (R_Heel = R_Centerline + W/2); return both "arcRadiusMm" (centerline R) and "heelRadiusMm" (outer heel R) plus "arcLengthMm" (total centerline arc length R_CL * rad) whenever visible or inferable from duct width.'
          : 'Return "arcRadiusMm" (centerline radius), "heelRadiusMm" (outer heel radius = R_CL + W/2 when width is known), and "arcLengthMm" (total arc length along the elbow) whenever visible or inferable.';

      const prompt = `You are a senior HVAC MEP estimator reading ONLY the specific Main Line duct run highlighted in amber/cyan (vertices P1..Pn, segments S1..Sn-1) on this crowded blueprint crop.
${roiInfo}
${ptsInfo}${segmentsInfo}${mainNameHint}${focusInstruction}${hintsSnippet}

Tasks:
1. Identify the main line's "mainLineName" (concise equipment/trunk name if visible, e.g. "Supply Trunk AHU-1", or keep empty string if none), "system" ("SUPPLY"|"RETURN"|"EXHAUST"|"FRESH"|"FLEX"|"MAIN_DUCT"|"OTHER") and default "shape" ("RECTANGULAR"|"ROUND"|"FLEX").
2. Read the primary duct cross-section size from labels/annotations along the highlighted amber path:
   - For rectangular duct (e.g., "600x400", "500/300"): return integer "widthMm" and "heightMm".
   - For round/flex duct (e.g., "Ø250"): return integer "diameterMm".
   - If a bottom/centerline elevation height tag is visible (e.g., "EL+3200", "BOP 2800", "FFL+3.20m"): return integer "elevationMm" (else 0).
3. For EVERY segment S1..Sn-1 (0-based segmentIndex) — and especially any focused segment or segment after a reducer/change — return an entry in "segments" with:
   - "segmentIndex" (0-based integer)
   - "name": nearby room/zone/branch/equipment tag (e.g. "Zone A", "VAV-04") in ${targetLang} (or empty string)
   - "shape": "RECTANGULAR" | "ROUND" | "FLEX"
   - "widthMm", "heightMm", "diameterMm", "elevationMm", "cfm" (0 if unknown)
   - "info": short engineering note in ${targetLang} (insulation, damper/branch detail, or nearby tag summary).
4. Inspect each vertex/turn (0-based vertexIndex) along P1..Pn and list visible fittings/events in "detectedEvents":
   - "fittingType": strictly one of "ELBOW_90", "ELBOW_45", "ELBOW_ARC", "OFFSET", "TEE_CONNECTION", "REDUCER", "DAMPER", "END_CAP"
   - Look closely for curved arc elbows ("ELBOW_ARC"), miter elbows, Z/S offsets ("OFFSET"), branch takeoffs/tees ("TEE_CONNECTION" with "connectionSize" if labeled), reducers/transitions ("REDUCER"), and dampers ("DAMPER").
   - Set "angleDeg" (e.g., 90 or 45), "arcRadiusMm" (0 if unknown), "heelRadiusMm" (0 if unknown), "arcLengthMm" (total elbow arc length in mm, 0 if unknown), "offsetDepthMm" (0 if unknown), and a short "note" in ${targetLang}.
   - ${radiusPrefNote}
5. Write a concise 1-sentence "summary" in ${targetLang}.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: mimeType || 'image/jpeg',
                data: imageBase64,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              mainLineName: { type: Type.STRING },
              system: { type: Type.STRING },
              shape: { type: Type.STRING },
              widthMm: { type: Type.INTEGER },
              heightMm: { type: Type.INTEGER },
              diameterMm: { type: Type.INTEGER },
              elevationMm: { type: Type.INTEGER },
              segments: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    segmentIndex: { type: Type.INTEGER },
                    name: { type: Type.STRING },
                    shape: { type: Type.STRING },
                    widthMm: { type: Type.INTEGER },
                    heightMm: { type: Type.INTEGER },
                    diameterMm: { type: Type.INTEGER },
                    elevationMm: { type: Type.INTEGER },
                    cfm: { type: Type.INTEGER },
                    info: { type: Type.STRING },
                  },
                  required: ['segmentIndex'],
                },
              },
              detectedEvents: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    vertexIndex: { type: Type.INTEGER },
                    fittingType: { type: Type.STRING },
                    angleDeg: { type: Type.INTEGER },
                    arcRadiusMm: { type: Type.INTEGER },
                    heelRadiusMm: { type: Type.INTEGER },
                    arcLengthMm: { type: Type.INTEGER },
                    offsetDepthMm: { type: Type.INTEGER },
                    connectionSize: { type: Type.STRING },
                    note: { type: Type.STRING },
                  },
                  required: ['vertexIndex', 'fittingType'],
                },
              },
            },
            required: ['summary', 'system', 'shape', 'detectedEvents'],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (err: unknown) {
      let message =
        err instanceof Error ? err.message : 'Unexpected server error reading duct run.';
      try {
        const parsedErr = JSON.parse(message) as { error?: { message?: string } };
        if (parsedErr?.error?.message) {
          message = parsedErr.error.message;
        }
      } catch {
        // Keep raw message
      }
      const statusCode =
        message.includes('GEMINI_API_KEY') || message.includes('API_KEY') ? 500 : 502;
      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/ai/smart-duct-scan', async (req, res) => {
    try {
      const {
        imageBase64,
        mimeType,
        textHints,
        layerNames,
        language,
      } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        textHints?: Array<{ text: string; x: number; y: number }>;
        layerNames?: string[];
        language?: 'ar' | 'en';
      };

      if (!imageBase64 || typeof imageBase64 !== 'string' || imageBase64.length > 14_000_000) {
        res.status(400).json({ error: 'Invalid or missing blueprint viewport image payload.' });
        return;
      }

      const safeMime =
        mimeType === 'image/png' || mimeType === 'image/webp' ? mimeType : 'image/jpeg';

      const ai = getAiClient();
      const targetLang = language === 'ar' ? 'Arabic' : 'English';
      const hintsSnippet =
        Array.isArray(textHints) && textHints.length > 0
          ? `\nVisible text labels in crop (normalized 0..1): ${JSON.stringify(
              textHints.slice(0, 50)
            )}`
          : '';
      const layersSnippet =
        Array.isArray(layerNames) && layerNames.length > 0
          ? `\nKnown CAD layers: ${layerNames.slice(0, 25).join(', ')}`
          : '';

      const prompt = `Analyze this HVAC mechanical blueprint viewport crop (possibly a crowded PDF or layerless raster drawing without CAD block names).
All returned coordinates (x, y) MUST be normalized [0.0, 1.0] within this cropped image (left=0, top=0, right=1, bottom=1).

Tasks:
1. Extract up to 18 visible HVAC duct runs in "ductLines":
   - Classify "shape": strictly "RECTANGULAR" (parallel double-wall runs), "ROUND" (circular/single-line rigid ducts or Ø-tagged), or "FLEX" (wavy/corrugated/spiral branch flex connections to diffusers).
   - Classify "system": strictly "SUPPLY", "RETURN", "EXHAUST", "FRESH", "FLEX", "MAIN_DUCT", or "OTHER".
   - Provide centerline polyline vertices in "points" (x,y in 0..1) tracing straight legs, elbows, offsets, and transitions.
   - Read nearby tags into optional "sizeTag" (e.g. "600x400", "Ø250"), integer "cfm" (0 if unseen), and integer "elevationMm" (0 if unseen).
2. Extract up to 40 visible HVAC symbols in "symbols":
   - "category": strictly one of "DIFFUSER" (square X-crossed ceiling diffusers, linear slot diffusers, grilles), "VAV" (VAV/CAV terminal boxes), "FCU" (FCU/AHU/fan coil units), "DAMPER" (VCD/FD/FSD dampers with slash/blade or tag), "REDUCER" (tapered transitions), "TEE" (branch tee takeoffs).
   - Return short descriptive "label" in ${targetLang}, exact "center" {x,y}, optional "sizeTag", integer "cfm" (0 if unseen), and "confidence" (0..1).
3. Write a concise 1-sentence "summary" in ${targetLang}.${hintsSnippet}${layersSnippet}`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: safeMime,
                data: imageBase64,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              ductLines: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    shape: { type: Type.STRING },
                    system: { type: Type.STRING },
                    sizeTag: { type: Type.STRING },
                    cfm: { type: Type.INTEGER },
                    elevationMm: { type: Type.INTEGER },
                    confidence: { type: Type.NUMBER },
                    points: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          x: { type: Type.NUMBER },
                          y: { type: Type.NUMBER },
                        },
                        required: ['x', 'y'],
                      },
                    },
                  },
                  required: ['shape', 'system', 'points', 'confidence'],
                },
              },
              symbols: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    category: { type: Type.STRING },
                    label: { type: Type.STRING },
                    sizeTag: { type: Type.STRING },
                    cfm: { type: Type.INTEGER },
                    confidence: { type: Type.NUMBER },
                    center: {
                      type: Type.OBJECT,
                      properties: {
                        x: { type: Type.NUMBER },
                        y: { type: Type.NUMBER },
                      },
                      required: ['x', 'y'],
                    },
                  },
                  required: ['category', 'label', 'center', 'confidence'],
                },
              },
            },
            required: ['summary', 'ductLines', 'symbols'],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText) as {
        summary?: string;
        ductLines?: Array<Record<string, unknown>>;
        symbols?: Array<Record<string, unknown>>;
      };

      const validShapes = new Set(['RECTANGULAR', 'ROUND', 'FLEX']);
      const validSystems = new Set([
        'SUPPLY',
        'RETURN',
        'EXHAUST',
        'FRESH',
        'FLEX',
        'MAIN_DUCT',
        'OTHER',
      ]);
      const validCats = new Set(['DIFFUSER', 'VAV', 'FCU', 'DAMPER', 'REDUCER', 'TEE']);

      const ductLines = Array.isArray(parsed.ductLines)
        ? parsed.ductLines
            .filter((d) => Array.isArray(d?.points) && d.points.length >= 2)
            .slice(0, 24)
            .map((d) => ({
              shape: validShapes.has(String(d.shape)) ? String(d.shape) : 'RECTANGULAR',
              system: validSystems.has(String(d.system)) ? String(d.system) : 'MAIN_DUCT',
              sizeTag: typeof d.sizeTag === 'string' && d.sizeTag.trim() ? d.sizeTag.trim() : undefined,
              cfm: typeof d.cfm === 'number' && d.cfm > 0 ? Math.round(d.cfm) : undefined,
              elevationMm:
                typeof d.elevationMm === 'number' && d.elevationMm !== 0
                  ? Math.round(d.elevationMm)
                  : undefined,
              confidence: typeof d.confidence === 'number' ? d.confidence : 0.85,
              points: (d.points as Array<{ x: number; y: number }>).map((p) => ({
                x: Math.max(0, Math.min(1, Number(p.x) || 0)),
                y: Math.max(0, Math.min(1, Number(p.y) || 0)),
              })),
            }))
        : [];

      const symbols = Array.isArray(parsed.symbols)
        ? parsed.symbols
            .filter((s) => s?.center && typeof (s.center as { x?: unknown }).x === 'number')
            .slice(0, 60)
            .map((s) => {
              const c = s.center as { x: number; y: number };
              return {
                category: validCats.has(String(s.category)) ? String(s.category) : 'DIFFUSER',
                label: typeof s.label === 'string' && s.label.trim() ? s.label.trim() : 'Symbol',
                sizeTag:
                  typeof s.sizeTag === 'string' && s.sizeTag.trim() ? s.sizeTag.trim() : undefined,
                cfm: typeof s.cfm === 'number' && s.cfm > 0 ? Math.round(s.cfm) : undefined,
                confidence: typeof s.confidence === 'number' ? s.confidence : 0.85,
                center: {
                  x: Math.max(0, Math.min(1, Number(c.x) || 0)),
                  y: Math.max(0, Math.min(1, Number(c.y) || 0)),
                },
              };
            })
        : [];

      res.json({
        summary: typeof parsed.summary === 'string' ? parsed.summary : '',
        ductLines,
        symbols,
      });
    } catch (err: unknown) {
      let message =
        err instanceof Error ? err.message : 'Unexpected server error in smart duct scan.';
      try {
        const parsedErr = JSON.parse(message) as { error?: { message?: string } };
        if (parsedErr?.error?.message) {
          message = parsedErr.error.message;
        }
      } catch {
        // Keep raw message
      }
      const statusCode =
        message.includes('GEMINI_API_KEY') || message.includes('API_KEY') ? 500 : 502;
      res.status(statusCode).json({ error: message });
    }
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: !disableHmr,
        ws: disableHmr ? false : { server: httpServer },
        allowedHosts: true,
        watch: disableHmr ? null : {},
      },
      plugins: disableHmr
        ? [
            {
              name: 'disable-vite-client-hmr-ws',
              transform(code, id) {
                if (id.includes('vite/dist/client/client.mjs')) {
                  return code.replace(
                    /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
                    `const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });`
                  );
                }
              },
            },
          ]
        : [],
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json');
          } else if (
            filePath.endsWith('sw.js') ||
            filePath.endsWith('registerSW.js') ||
            path.basename(filePath).startsWith('workbox-')
          ) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`ScaleMeter server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start ScaleMeter server:', err);
  process.exit(1);
});
