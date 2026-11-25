import 'dotenv/config';
import express from 'express';
import fs from 'fs';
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

      const instruction = `You are a precision CAD & architectural blueprint selection assistant.
${roiInfo}
${tapInfo}
${userIntent}

Below are exact vector candidates extracted from the blueprint (coordinates in full-sheet normalized [0..1], with layer names if DWG):
${candSnippet}${hintsSnippet}

Instructions:
1. Pick the single best matching candidate from the candidates list and return its exact "candidateId" as "matchedCandidateId".
2. Return up to 3 runner-up candidate IDs in "alternativeCandidateIds" (ordered best to worst) in case the user wants to cycle matches.
3. Only if NO candidate matches what is visually drawn in the image (e.g. raster-only PDF/image without vector candidates), return "matchedCandidateId": "" and specify exact full-sheet normalized endpoints "fallbackP1" and "fallbackP2" in [0..1].
4. Explain briefly why you chose this line/polyline/polygon in ${targetLang} ("reason"), and set "confidence" in [0..1].`;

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
              reason: { type: Type.STRING },
              confidence: { type: Type.NUMBER },
              alternativeCandidateIds: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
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

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ScaleMeter server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start ScaleMeter server:', err);
  process.exit(1);
});
