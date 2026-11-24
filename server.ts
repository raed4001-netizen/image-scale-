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
