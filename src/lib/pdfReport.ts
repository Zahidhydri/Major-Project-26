import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import {
  BighaPreset,
  CapturedPoint,
  NtripConfig,
  PolygonDisplayMode,
  PropertyRecord,
  SurveyMetrics,
  SurveyProject,
  VerificationMetadata,
} from '@/types/survey';
import {
  BIGHA_PRESETS,
  formatDMS,
  formatHectareAreSqm,
  getEffectivePolygonGeometry,
} from './geo';
import { createSurveyVerification, saveVerifiedRecordToRegistry } from './verification';

export interface GeneratePdfParams {
  projectId?: string;
  title: string;
  property: PropertyRecord;
  points: CapturedPoint[];
  metrics: SurveyMetrics;
  displayMode: PolygonDisplayMode;
  bighaPreset: BighaPreset;
  ntripConfig?: NtripConfig;
}

/**
 * Generates an official DILRMP/ULPIN-aligned, SHA-256 hashed, QR-coded PDF Survey Certificate.
 */
export async function generateSurveyPdfReport(
  params: GeneratePdfParams
): Promise<{
  filename: string;
  verification: VerificationMetadata;
  verifyUrl: string;
}> {
  const { verification, verifyUrl } = await createSurveyVerification({
    projectId: params.projectId,
    title: params.title,
    property: params.property,
    points: params.points,
    metrics: params.metrics,
  });

  // Save to local verification registry for instant lookup
  const snapshotProject: SurveyProject = {
    id: params.projectId || verification.reportId,
    title: params.title,
    clientName: params.property.ownerName,
    locationName: [params.property.village, params.property.tehsil, params.property.district, params.property.state]
      .filter(Boolean)
      .join(', '),
    property: params.property,
    bighaPreset: params.bighaPreset,
    points: params.points,
    metrics: params.metrics,
    verification,
    createdAt: verification.generatedAt,
    updatedAt: verification.generatedAt,
  };
  saveVerifiedRecordToRegistry(snapshotProject, verification);

  const qrDataUrl = await QRCode.toDataURL(verifyUrl, {
    width: 240,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: { dark: '#0f172a', light: '#ffffff' },
  });

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;

  const drawPageFooter = (pageNum: number, totalPages: number) => {
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `GeoVerify Digital Cadastral Platform • Report ID: ${verification.reportId} • SHA-256 Verified`,
      margin,
      pageHeight - 7.5
    );
    doc.text(`Page ${pageNum} of ${totalPages}`, pageWidth - margin, pageHeight - 7.5, {
      align: 'right',
    });
  };

  // --- HEADER BANNER ---
  doc.setFillColor(15, 23, 42); // Slate-900
  doc.rect(0, 0, pageWidth, 27, 'F');
  doc.setFillColor(8, 145, 178); // Cyan-600 accent strip
  doc.rect(0, 27, pageWidth, 1.5, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('GEOVERIFY — CADASTRAL LAND SURVEY CERTIFICATE', margin, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(186, 230, 253);
  doc.text(
    'DILRMP & ULPIN (Bhu-Aadhaar) Aligned Digital Parcel Verification Record',
    margin,
    17
  );
  doc.setTextColor(203, 213, 225);
  doc.setFontSize(7.8);
  doc.text(
    `Report ID: ${verification.reportId}   |   Issued: ${new Date(
      verification.generatedAt
    ).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}`,
    margin,
    23
  );

  // Verification Pill in Header Right
  doc.setFillColor(16, 185, 129);
  doc.roundedRect(pageWidth - margin - 38, 7, 38, 13, 2, 2, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('CRYPTOGRAPHICALLY', pageWidth - margin - 19, 12.2, { align: 'center' });
  doc.text('HASHED & QR SEALED', pageWidth - margin - 19, 16.5, { align: 'center' });

  let y = 34;

  // --- SECTION 1: PROPERTY & DILRMP METADATA ---
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, y, contentWidth, 6.5, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('1. PROPERTY & DILRMP / ULPIN IDENTIFICATION', margin + 2.5, y + 4.5);
  y += 8.5;

  const prop = params.property;
  const metaRows: Array<[string, string, string, string]> = [
    [
      'Property / Parcel Name',
      prop.propertyName || params.title,
      'ULPIN (Bhu-Aadhaar)',
      `${prop.ulpin || 'Not Assigned'} (${prop.ulpinSource === 'official' ? 'Official' : 'Geo-Preview'})`,
    ],
    [
      'Khasra / Survey / Gat No.',
      prop.khasraNumber || '—',
      'Khata / Patta No.',
      prop.khataNumber || '—',
    ],
    [
      'Village / Mouza',
      prop.village || '—',
      'Tehsil / Taluka',
      prop.tehsil || '—',
    ],
    [
      'District',
      prop.district || '—',
      'State / UT',
      prop.state || '—',
    ],
    [
      'Owner / Claimant',
      prop.ownerName || '—',
      'Land Classification',
      (prop.landCategory || 'agricultural').toUpperCase(),
    ],
    [
      'Surveyor & License',
      `${prop.surveyorName || 'Licensed Surveyor'}${prop.surveyorLicenseId ? ` (${prop.surveyorLicenseId})` : ''}`,
      'GNSS / NTRIP Profile',
      `${prop.hardwareProfile || 'ESP32 + LC29H RTK'}${
        params.ntripConfig?.enabled ? ` • ${params.ntripConfig.mountpoint}` : ''
      }`,
    ],
  ];

  const colW = contentWidth / 2;
  const labelW = 34;
  doc.setFontSize(7.8);
  metaRows.forEach((row) => {
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.rect(margin, y, colW, 6.5);
    doc.rect(margin + colW, y, colW, 6.5);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(71, 85, 105);
    doc.text(row[0], margin + 2, y + 4.3);
    doc.text(row[2], margin + colW + 2, y + 4.3);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(doc.splitTextToSize(row[1], colW - labelW - 3)[0] || '—', margin + labelW, y + 4.3);
    doc.text(
      doc.splitTextToSize(row[3], colW - labelW - 3)[0] || '—',
      margin + colW + labelW,
      y + 4.3
    );
    y += 6.5;
  });

  y += 5;

  // --- SECTION 2: PARCEL GEOMETRY SKETCH + AREA SCHEDULE (2 COLUMNS) ---
  const sketchBoxW = 92;
  const sketchBoxH = 74;
  const statsBoxX = margin + sketchBoxW + 4;
  const statsBoxW = contentWidth - sketchBoxW - 4;

  // Left: Vector Parcel Sketch
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  doc.rect(margin, y, sketchBoxW, sketchBoxH, 'FD');

  doc.setFillColor(15, 23, 42);
  doc.rect(margin, y, sketchBoxW, 6, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('2. SCALED PARCEL BOUNDARY SKETCH (WGS84)', margin + 2.5, y + 4.2);

  const { vertices, renderRingLatLng } = getEffectivePolygonGeometry(
    params.points,
    params.displayMode
  );

  // Project lat/lng onto local planar meters around centroid for accurate aspect-ratio drawing
  const cLat = params.metrics.centroid?.lat ?? vertices[0]?.lat ?? 0;
  const cLng = params.metrics.centroid?.lng ?? vertices[0]?.lng ?? 0;
  const cosLat = Math.max(0.1, Math.cos((cLat * Math.PI) / 180));

  const projectedRing = renderRingLatLng.map(([lat, lng]) => ({
    x: (lng - cLng) * 111319.49 * cosLat,
    y: (lat - cLat) * 111319.49,
  }));

  const projectedVerts = vertices.map((p) => ({
    num: p.pointNumber,
    x: (p.lng - cLng) * 111319.49 * cosLat,
    y: (p.lat - cLat) * 111319.49,
  }));

  const xs = projectedRing.map((p) => p.x);
  const ys = projectedRing.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);

  const pad = 11;
  const drawAreaX = margin + pad;
  const drawAreaY = y + 6 + pad;
  const drawAreaW = sketchBoxW - pad * 2;
  const drawAreaH = sketchBoxH - 6 - pad * 2;
  const scale = Math.min(drawAreaW / spanX, drawAreaH / spanY);

  const toCanvas = (px: number, py: number) => ({
    cx: drawAreaX + (drawAreaW - spanX * scale) / 2 + (px - minX) * scale,
    cy: drawAreaY + (drawAreaH - spanY * scale) / 2 + (maxY - py) * scale,
  });

  // Subtle Grid inside sketch box
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.15);
  for (let gx = margin + 12; gx < margin + sketchBoxW; gx += 12) {
    doc.line(gx, y + 6, gx, y + sketchBoxH);
  }
  for (let gy = y + 18; gy < y + sketchBoxH; gy += 12) {
    doc.line(margin, gy, margin + sketchBoxW, gy);
  }

  // Draw Polygon Fill & Edges
  const canvasPoints = projectedRing.map((p) => toCanvas(p.x, p.y));
  if (canvasPoints.length >= 3) {
    doc.setFillColor(224, 242, 254); // light sky fill
    doc.setDrawColor(2, 132, 199); // sky-600
    doc.setLineWidth(0.6);

    const lines: Array<[number, number]> = [];
    for (let i = 1; i < canvasPoints.length; i++) {
      lines.push([canvasPoints[i].cx - canvasPoints[i - 1].cx, canvasPoints[i].cy - canvasPoints[i - 1].cy]);
    }
    doc.lines(lines, canvasPoints[0].cx, canvasPoints[0].cy, [1, 1], 'FD', true);
  }

  // Draw Vertex Dots & Labels
  projectedVerts.forEach((v, idx) => {
    const { cx, cy } = toCanvas(v.x, v.y);
    if (idx === 0) {
      doc.setFillColor(16, 185, 129);
    } else {
      doc.setFillColor(15, 23, 42);
    }
    doc.circle(cx, cy, 1.4, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`P${v.num}`, cx + 1.8, cy - 1.2);
  });

  // Centroid Crosshair
  const centerPt = toCanvas(0, 0);
  doc.setDrawColor(225, 29, 72);
  doc.setLineWidth(0.3);
  doc.line(centerPt.cx - 2, centerPt.cy, centerPt.cx + 2, centerPt.cy);
  doc.line(centerPt.cx, centerPt.cy - 2, centerPt.cx, centerPt.cy + 2);

  // North Arrow (top-right inside sketch)
  const naX = margin + sketchBoxW - 7;
  const naY = y + 14;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.4);
  doc.line(naX, naY + 4, naX, naY - 3);
  doc.line(naX, naY - 3, naX - 1.5, naY - 0.5);
  doc.line(naX, naY - 3, naX + 1.5, naY - 0.5);
  doc.setFontSize(6.5);
  doc.text('N', naX, naY - 4.2, { align: 'center' });

  // Scale bar at bottom of sketch
  const barMeters = Math.max(1, Math.round(spanX / 3));
  const barWidthMm = Math.min(28, barMeters * scale);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.line(margin + 4, y + sketchBoxH - 4, margin + 4 + barWidthMm, y + sketchBoxH - 4);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Approx. Span: ${spanX.toFixed(1)}m × ${spanY.toFixed(1)}m  |  UTM ${params.metrics.utmZone || ''}`,
    margin + 4,
    y + sketchBoxH - 6
  );

  // Right: Area & Perimeter Schedule
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(148, 163, 184);
  doc.rect(statsBoxX, y, statsBoxW, sketchBoxH, 'FD');

  doc.setFillColor(15, 23, 42);
  doc.rect(statsBoxX, y, statsBoxW, 6, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('3. AREA & GEOMETRY SCHEDULE', statsBoxX + 2.5, y + 4.2);

  let sy = y + 11;
  const bighaInfo = BIGHA_PRESETS[params.bighaPreset] || BIGHA_PRESETS.standard_pucca;
  const areaRows: Array<[string, string]> = [
    ['RoR Format (Ha-Are-m²)', formatHectareAreSqm(params.metrics.areaSqMeters)],
    [
      'Total Area (Sq. Meters)',
      `${params.metrics.areaSqMeters.toLocaleString('en-IN', { maximumFractionDigits: 2 })} m²`,
    ],
    ['Hectares / Acres', `${params.metrics.areaHectares.toFixed(4)} Ha  /  ${params.metrics.areaAcres.toFixed(4)} Ac`],
    [
      'Sq. Feet',
      `${params.metrics.areaSqFeet.toLocaleString('en-IN', { maximumFractionDigits: 1 })} sq.ft`,
    ],
    ['Guntha (101.17 m²)', `${params.metrics.areaGuntha.toFixed(2)} Guntha`],
    [`Bigha (${bighaInfo.sqMeters.toFixed(0)} m²)`, `${params.metrics.areaBigha.toFixed(3)} Bigha`],
    [
      'Total Perimeter',
      `${params.metrics.perimeterMeters.toFixed(2)} m (${params.metrics.perimeterFeet.toFixed(1)} ft)`,
    ],
    [
      'Boundary Vertices',
      `${params.metrics.pointCount} pts  (Mode: ${params.displayMode})`,
    ],
    [
      'Closing Error / Topology',
      `${params.metrics.closureDistanceMeters.toFixed(2)} m  •  ${
        params.metrics.hasKinks ? `Kinks: ${params.metrics.kinkCount}` : 'Valid Simple Polygon'
      }`,
    ],
  ];

  areaRows.forEach(([label, val], idx) => {
    if (idx % 2 === 0) {
      doc.setFillColor(241, 245, 249);
      doc.rect(statsBoxX + 1.5, sy - 3.6, statsBoxW - 3, 5.8, 'F');
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(71, 85, 105);
    doc.text(label, statsBoxX + 3, sy);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(val, statsBoxX + statsBoxW - 3, sy, { align: 'right' });
    sy += 6.7;
  });

  y += sketchBoxH + 5;

  // --- SECTION 4: CRYPTOGRAPHIC INTEGRITY & QR VERIFICATION ---
  doc.setFillColor(240, 253, 250);
  doc.setDrawColor(20, 184, 166);
  doc.setLineWidth(0.35);
  doc.rect(margin, y, contentWidth, 34, 'FD');

  doc.addImage(qrDataUrl, 'PNG', margin + 3, y + 3, 28, 28);

  const tx = margin + 34;
  doc.setTextColor(15, 118, 110);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('4. TAMPER-PROOF CRYPTOGRAPHIC VERIFICATION SEAL (SHA-256)', tx, y + 6.5);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.text(
    'Scan the QR code to verify parcel coordinates, ULPIN, owner details, and area metrics online/offline.',
    tx,
    y + 11.5
  );

  doc.setFont('courier', 'bold');
  doc.setFontSize(7.3);
  doc.setTextColor(30, 41, 59);
  doc.text(`SHA-256: ${verification.sha256Hash}`, tx, y + 17.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Centroid: ${cLat.toFixed(7)}°, ${cLng.toFixed(7)}°  |  Canonical Schema: ${verification.canonicalVersion}`,
    tx,
    y + 23
  );
  doc.text(
    `Any modification to coordinates, area, or property metadata invalidates this cryptographic signature.`,
    tx,
    y + 28.5
  );

  y += 39;

  // --- SECTION 5: BOUNDARY VERTEX COORDINATE & TRAVERSE TABLE ---
  const drawTableHeader = (startY: number) => {
    doc.setFillColor(15, 23, 42);
    doc.rect(margin, startY, contentWidth, 6.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text('PT#', margin + 2, startY + 4.4);
    doc.text('LATITUDE (DD / DMS)', margin + 14, startY + 4.4);
    doc.text('LONGITUDE (DD / DMS)', margin + 63, startY + 4.4);
    doc.text('ACCURACY / FIX', margin + 113, startY + 4.4);
    doc.text('NEXT EDGE (DIST / BRG)', margin + 152, startY + 4.4);
    return startY + 6.5;
  };

  doc.setFillColor(241, 245, 249);
  doc.rect(margin, y, contentWidth, 6, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('5. BOUNDARY VERTICES & SIDE TRAVERSE SCHEDULE', margin + 2.5, y + 4.2);
  y += 7;
  y = drawTableHeader(y);

  const rowHeight = 7.2;
  vertices.forEach((pt, idx) => {
    if (y + rowHeight > pageHeight - 30) {
      doc.addPage();
      y = 14;
      y = drawTableHeader(y);
    }

    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, contentWidth, rowHeight, 'F');
    }
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);

    const seg = params.metrics.segments[idx];
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.3);
    doc.setTextColor(15, 23, 42);
    doc.text(`P${pt.pointNumber}`, margin + 2, y + 4.7);

    doc.setFont('courier', 'normal');
    doc.setFontSize(6.8);
    doc.text(`${pt.lat.toFixed(7)}°`, margin + 14, y + 3.2);
    doc.setTextColor(100, 116, 139);
    doc.text(formatDMS(pt.lat, true), margin + 14, y + 6.1);

    doc.setTextColor(15, 23, 42);
    doc.text(`${pt.lng.toFixed(7)}°`, margin + 63, y + 3.2);
    doc.setTextColor(100, 116, 139);
    doc.text(formatDMS(pt.lng, false), margin + 63, y + 6.1);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    const accStr = pt.accuracy !== undefined ? `±${pt.accuracy.toFixed(2)}m` : '—';
    const fixStr = pt.fixType || 'GNSS';
    doc.text(`${accStr} (${fixStr})`, margin + 113, y + 4.7);

    if (seg) {
      doc.text(
        `P${seg.fromPointNumber}->P${seg.toPointNumber}: ${seg.lengthMeters.toFixed(2)}m (${seg.bearingDegrees.toFixed(1)}°)`,
        margin + 152,
        y + 4.7
      );
    }

    y += rowHeight;
  });

  // Signature block on final page
  if (y + 24 > pageHeight - 16) {
    doc.addPage();
    y = 20;
  } else {
    y += 10;
  }

  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.line(margin, y + 10, margin + 65, y + 10);
  doc.line(pageWidth - margin - 65, y + 10, pageWidth - margin, y + 10);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(15, 23, 42);
  doc.text('Field Surveyor Signature', margin, y + 14.5);
  doc.text('Authorizing Revenue / GIS Officer', pageWidth - margin - 65, y + 14.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `${prop.surveyorName || 'Licensed Surveyor'}${prop.surveyorLicenseId ? ` • ID: ${prop.surveyorLicenseId}` : ''}`,
    margin,
    y + 18.5
  );
  doc.text('Verified via GeoVerify DILRMP Registry', pageWidth - margin - 65, y + 18.5);

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawPageFooter(p, totalPages);
  }

  const cleanSlug = (prop.propertyName || params.title || 'parcel')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_');
  const filename = `${cleanSlug}_${verification.reportId}.pdf`;
  doc.save(filename);

  return { filename, verification, verifyUrl };
}

