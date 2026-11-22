import { jsPDF } from 'jspdf';
import {
  AppLanguage,
  MeasurementItem,
  PageCalibration,
  Project,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { generateThumbnailFromBlob } from './pdfEngine';

/**
 * Generates a real 2-page technical blueprint PDF (Architectural Floorplan + Mechanical Bracket Detail)
 * so users can immediately test scale calibration, multi-page navigation, copying scale across pages,
 * distance, angle, area polygons, and notes.
 */
export async function createSampleBlueprintProject(language: AppLanguage): Promise<{
  project: Project;
  blob: Blob;
  calibrations: PageCalibration[];
  measurements: MeasurementItem[];
}> {
  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'pt',
    format: 'a4', // 841.89 x 595.28 pt
  });

  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();

  // ---------------- PAGE 1: ARCHITECTURAL STUDIO FLOORPLAN ----------------
  // Blueprint dark-navy technical sheet background? Or crisp CAD light sheet for contrast with dark workspace!
  // Crisp white/ivory architectural blueprint sheet looks ultra-sharp inside the dark obsidian CAD workspace.
  pdf.setFillColor(248, 250, 252);
  pdf.rect(0, 0, W, H, 'F');

  // Subtle drafting grid
  pdf.setDrawColor(226, 232, 240);
  pdf.setLineWidth(0.5);
  for (let x = 36; x < W - 36; x += 24) {
    pdf.line(x, 36, x, H - 36);
  }
  for (let y = 36; y < H - 36; y += 24) {
    pdf.line(36, y, W - 36, y);
  }

  // Outer border & title block
  pdf.setDrawColor(30, 41, 59);
  pdf.setLineWidth(1.5);
  pdf.rect(28, 28, W - 56, H - 56);

  // Title block bottom-right
  pdf.setFillColor(241, 245, 249);
  pdf.rect(W - 268, H - 88, 240, 60, 'FD');
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text('SHEET A-101 : STUDIO FLOORPLAN', W - 256, H - 66);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(71, 85, 105);
  pdf.text('REF WALL: NORTH GALLERY = 5.00 m', W - 256, H - 48);
  pdf.text('DRAWN FOR SCALEMETER CALIBRATION', W - 256, H - 35);

  // Architectural Main Walls (Thick dark CAD walls)
  // Building footprint: x from 120 to 700, y from 100 to 460
  pdf.setDrawColor(15, 23, 42);
  pdf.setLineWidth(5);
  // Outer perimeter with door opening at bottom
  pdf.line(120, 100, 700, 100); // Top wall (580 pt -> 5.00 m ref on upper wing!)
  pdf.line(700, 100, 700, 460); // Right wall
  pdf.line(700, 460, 440, 460); // Bottom right wall
  pdf.line(360, 460, 120, 460); // Bottom left wall
  pdf.line(120, 460, 120, 100); // Left wall

  // Interior partition walls
  pdf.setLineWidth(3.5);
  // Studio Office / Lab room top-right: x=440..700, y=100..280
  pdf.line(440, 100, 440, 220);
  pdf.line(440, 280, 700, 280);
  // Angled bay wall bottom-left utility chamfer
  pdf.line(120, 340, 230, 460);

  // Door swing arcs (thin CAD lines)
  pdf.setDrawColor(100, 116, 139);
  pdf.setLineWidth(0.9);
  // Main entrance door leaf
  pdf.line(360, 460, 360, 385);
  // Quarter circle approximation for door swing
  for (let i = 0; i < 16; i++) {
    const a1 = (Math.PI / 2) * (i / 16);
    const a2 = (Math.PI / 2) * ((i + 1) / 16);
    pdf.line(
      360 + Math.sin(a1) * 75,
      460 - Math.cos(a1) * 75,
      360 + Math.sin(a2) * 75,
      460 - Math.cos(a2) * 75
    );
  }

  // Reference Scale Bar clearly drawn at top of plan (from x=120 to x=440, length = 320pt -> 5.00 m)
  pdf.setDrawColor(180, 83, 9);
  pdf.setLineWidth(1.4);
  pdf.line(120, 74, 440, 74);
  pdf.line(120, 68, 120, 80);
  pdf.line(440, 68, 440, 80);
  pdf.setTextColor(180, 83, 9);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9.5);
  pdf.text('KNOWN REFERENCE SPAN = 5.00 m', 208, 66);

  // Furniture / Equipment CAD outlines
  pdf.setDrawColor(71, 85, 105);
  pdf.setLineWidth(1);
  // Drafting table in main zone
  pdf.rect(175, 165, 160, 75);
  pdf.rect(190, 180, 130, 45);
  // Workbench in top-right room
  pdf.rect(520, 130, 150, 48);
  // Conference table bottom-right
  pdf.rect(500, 340, 140, 70);

  // Room labels
  pdf.setTextColor(51, 65, 85);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.text('MAIN GALLERY / STUDIO', 180, 290);
  pdf.text('DESIGN LAB', 530, 225);
  pdf.text('MEETING BAY', 530, 380);

  // ---------------- PAGE 2: MECHANICAL BRACKET DETAIL ----------------
  pdf.addPage('a4', 'landscape');
  pdf.setFillColor(248, 250, 252);
  pdf.rect(0, 0, W, H, 'F');

  // Grid
  pdf.setDrawColor(226, 232, 240);
  pdf.setLineWidth(0.5);
  for (let x = 36; x < W - 36; x += 24) {
    pdf.line(x, 36, x, H - 36);
  }
  for (let y = 36; y < H - 36; y += 24) {
    pdf.line(36, y, W - 36, y);
  }

  // Border + Title Block
  pdf.setDrawColor(30, 41, 59);
  pdf.setLineWidth(1.5);
  pdf.rect(28, 28, W - 56, H - 56);
  pdf.setFillColor(241, 245, 249);
  pdf.rect(W - 268, H - 88, 240, 60, 'FD');
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text('SHEET M-202 : MOUNTING BRACKET', W - 256, H - 66);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(71, 85, 105);
  pdf.text('REF BASEPLATE = 240.0 mm', W - 256, H - 48);
  pdf.text('TOLERANCE: ±0.2 mm · STEEL 304', W - 256, H - 35);

  // Mechanical L-bracket profile
  pdf.setDrawColor(15, 23, 42);
  pdf.setLineWidth(3);
  // Base plate + gusset + vertical flange
  pdf.line(180, 410, 620, 410); // Bottom edge (440 pt -> 240 mm)
  pdf.line(620, 410, 620, 345);
  pdf.line(620, 345, 310, 345);
  pdf.line(310, 345, 245, 160); // Angled gusset strut
  pdf.line(245, 160, 180, 160);
  pdf.line(180, 160, 180, 410);

  // Bolt holes
  pdf.setLineWidth(1.5);
  pdf.circle(540, 377, 16);
  pdf.circle(430, 377, 16);
  pdf.circle(212, 210, 14);

  // Centerlines
  pdf.setDrawColor(100, 116, 139);
  pdf.setLineWidth(0.7);
  pdf.line(540, 350, 540, 404);
  pdf.line(430, 350, 430, 404);
  pdf.line(190, 210, 234, 210);

  // Reference dimension callout at bottom
  pdf.setDrawColor(180, 83, 9);
  pdf.setLineWidth(1.3);
  pdf.line(180, 445, 620, 445);
  pdf.line(180, 438, 180, 452);
  pdf.line(620, 438, 620, 452);
  pdf.setTextColor(180, 83, 9);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9.5);
  pdf.text('KNOWN BASEPLATE WIDTH = 240 mm', 315, 463);

  const blob = pdf.output('blob');
  const { pageCount, thumbnailDataUrl } = await generateThumbnailFromBlob(blob, 'PDF');

  const projectId = `sample-${Date.now()}`;
  const now = Date.now();
  const t = TRANSLATIONS[language];

  const project: Project = {
    id: projectId,
    title: t.sampleProjectTitle,
    sourceType: 'PDF',
    mimeType: 'application/pdf',
    pageCount,
    thumbnailDataUrl,
    createdAt: now,
    updatedAt: now,
    isSample: true,
  };

  // Pre-calibrate page 0 (120/W .. 440/W = 5.00 m) and add starter measurements
  const page0Cal: PageCalibration = {
    id: `${projectId}:0`,
    projectId,
    pageIndex: 0,
    p1: { x: 120 / W, y: 74 / H },
    p2: { x: 440 / W, y: 74 / H },
    realLength: 5,
    unit: 'm',
    pageWidthPx: W,
    pageHeightPx: H,
    updatedAt: now,
  };

  const page1Cal: PageCalibration = {
    id: `${projectId}:1`,
    projectId,
    pageIndex: 1,
    p1: { x: 180 / W, y: 445 / H },
    p2: { x: 620 / W, y: 445 / H },
    realLength: 240,
    unit: 'mm',
    pageWidthPx: W,
    pageHeightPx: H,
    updatedAt: now,
  };

  const measurements: MeasurementItem[] = [
    {
      id: `m-${now}-1`,
      projectId,
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 120 / W, y: 100 / H },
        { x: 700 / W, y: 100 / H },
      ],
      label: '',
      color: '#00E5FF',
      createdAt: now + 1,
    },
    {
      id: `m-${now}-2`,
      projectId,
      pageIndex: 0,
      type: 'AREA',
      points: [
        { x: 440 / W, y: 100 / H },
        { x: 700 / W, y: 100 / H },
        { x: 700 / W, y: 280 / H },
        { x: 440 / W, y: 280 / H },
      ],
      label: '',
      color: '#34D399',
      createdAt: now + 2,
    },
    {
      id: `m-${now}-3`,
      projectId,
      pageIndex: 0,
      type: 'ANGLE',
      points: [
        { x: 120 / W, y: 250 / H },
        { x: 120 / W, y: 340 / H },
        { x: 230 / W, y: 460 / H },
      ],
      label: '',
      color: '#FB7185',
      createdAt: now + 3,
    },
    {
      id: `m-${now}-4`,
      projectId,
      pageIndex: 0,
      type: 'NOTE',
      points: [{ x: 255 / W, y: 295 / H }],
      label: t.sampleNotes.livingRoom,
      color: '#A78BFA',
      createdAt: now + 4,
    },
    {
      id: `m-${now}-5`,
      projectId,
      pageIndex: 1,
      type: 'ANGLE',
      points: [
        { x: 310 / W, y: 345 / H },
        { x: 245 / W, y: 160 / H },
        { x: 180 / W, y: 160 / H },
      ],
      label: '',
      color: '#FB7185',
      createdAt: now + 5,
    },
    {
      id: `m-${now}-6`,
      projectId,
      pageIndex: 1,
      type: 'NOTE',
      points: [{ x: 540 / W, y: 377 / H }],
      label: t.sampleNotes.detailBracket,
      color: '#A78BFA',
      createdAt: now + 6,
    },
  ];

  return {
    project,
    blob,
    calibrations: [page0Cal, page1Cal],
    measurements,
  };
}
