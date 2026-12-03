import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { Task, User } from '../types/index.ts';

export interface ThermalLabelData {
  taskId: string;
  itemName: string;
  conservation: string;
  originalExpiry: string; // DD/MM/AA (editable)
  manipulationDate: string; // DD/MM/AA (fixed by system)
  expiryDate: string; // DD/MM/AA (editable)
  lot: string;
  responsible: string;
  controlCode: string; // ex: #369006
}

export const CONSERVATION_PRESETS = [
  'CONGELADO',
  'RESFRIADO',
  'REFRIGERADO',
  'AMBIENTE',
  'SECO',
] as const;

export const formatDateDDMMYY = (date: Date): string => {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = String(date.getFullYear()).slice(-2);
  return `${day}/${month}/${year}`;
};

export const formatDateCompactDDMMYY = (date: Date): string => {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = String(date.getFullYear()).slice(-2);
  return `${day}${month}${year}`;
};

export const getTodayDDMMYY = (): string => formatDateDDMMYY(new Date());

export const addDaysFromTodayDDMMYY = (days: number): string => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return formatDateDDMMYY(d);
};

export const isoOrInputDateToDDMMYY = (value?: string | null): string => {
  if (!value) return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  // Already DD/MM/AA
  if (/^\d{2}\/\d{2}\/\d{2}$/.test(trimmed)) return trimmed;
  // DD/MM/AAAA
  const brFull = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (brFull) return `${brFull[1]}/${brFull[2]}/${brFull[3].slice(-2)}`;
  // YYYY-MM-DD or ISO timestamp
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1].slice(-2)}`;
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return formatDateDDMMYY(parsed);
  }
  return '';
};

export const ddMmYyToInputDate = (value?: string | null): string => {
  if (!value) return '';
  const match = value.trim().match(/^(\d{2})\/(\d{2})\/(\d{2})$/);
  if (!match) return '';
  const [, dd, mm, yy] = match;
  return `20${yy}-${mm}-${dd}`;
};

export const maskDateDDMMYYInput = (raw: string): string => {
  const digits = raw.replace(/\D/g, '').slice(0, 6);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
};

export const generateLabelControlCode = (taskId: string): string => {
  let hash = 2166136261;
  const source = taskId || String(Date.now());
  for (let i = 0; i < source.length; i += 1) {
    hash ^= source.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const numeric = (Math.abs(hash) % 900000) + 100000;
  return `#${numeric}`;
};

export const buildDefaultThermalLabelData = (
  task: Task,
  currentUser?: User | null
): ThermalLabelData => {
  const now = new Date();
  const manipulationDate = formatDateDDMMYY(now);

  const itemName = (task.title || task.fichaTecnica?.nomeItem || 'ITEM DE ESTOQUE')
    .trim()
    .toUpperCase();

  // Derive suggested lot from card production / stock date + item or ficha name
  const latestProduction =
    task.productionRecords && task.productionRecords.length > 0
      ? task.productionRecords[0]
      : null;
  const lotDateSource = latestProduction?.createdAt || task.stockedAt || task.createdAt;
  const parsedLotDate = lotDateSource ? new Date(lotDateSource) : now;
  const lotDatePrefix = !Number.isNaN(parsedLotDate.getTime())
    ? formatDateCompactDDMMYY(parsedLotDate)
    : formatDateCompactDDMMYY(now);

  const fichaName = (latestProduction?.nomeItem || task.fichaTecnica?.nomeItem || '')
    .trim()
    .toUpperCase();
  const lotSuffix =
    fichaName && fichaName !== itemName
      ? fichaName
      : (task.tags?.[0]?.name || '').trim().toUpperCase();
  const lot = lotSuffix ? `${lotDatePrefix} - ${lotSuffix}` : lotDatePrefix;

  // Suggest expiry date if dueDate is present and >= today
  let expiryDate = '';
  if (task.dueDate) {
    const due = new Date(task.dueDate);
    if (!Number.isNaN(due.getTime())) {
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      if (due.getTime() >= todayStart) {
        expiryDate = formatDateDDMMYY(due);
      }
    }
  }

  // Detect conservation hint from tags or description if present
  const tagText = (task.tags || [])
    .map((t) => t.name.toUpperCase())
    .join(' ');
  let conservation = '';
  for (const preset of CONSERVATION_PRESETS) {
    if (tagText.includes(preset)) {
      conservation = preset;
      break;
    }
  }

  const responsible = (
    currentUser?.name ||
    task.stockedByUserName ||
    latestProduction?.producedByUserName ||
    ''
  )
    .trim()
    .toUpperCase();

  return {
    taskId: task.id,
    itemName,
    conservation,
    originalExpiry: '',
    manipulationDate,
    expiryDate,
    lot,
    responsible,
    controlCode: generateLabelControlCode(task.id),
  };
};

export const buildQrPayload = (data: ThermalLabelData): string => {
  const parts = [
    'OPERATASK',
    `COD:${data.controlCode}`,
    `ID:${data.taskId}`,
    `ITEM:${data.itemName.trim().toUpperCase()}`,
  ];
  if (data.lot.trim()) parts.push(`LOTE:${data.lot.trim().toUpperCase()}`);
  parts.push(`MANIP:${data.manipulationDate}`);
  if (data.expiryDate.trim()) parts.push(`VAL:${data.expiryDate.trim()}`);
  return parts.join('|');
};

export const generateQrDataUrl = async (data: ThermalLabelData): Promise<string> => {
  const payload = buildQrPayload(data);
  return QRCode.toDataURL(payload, {
    errorCorrectionLevel: 'M',
    margin: 0,
    width: 256,
    color: {
      dark: '#000000',
      light: '#FFFFFF',
    },
  });
};

const slugifyFilename = (text: string): string => {
  const clean = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return clean || 'etiqueta';
};

export interface GeneratedThermalPdf {
  blob: Blob;
  file: File;
  filename: string;
}

/**
 * Generates an exact 60mm x 60mm monochrome high-contrast PDF with `quantity` pages
 * (1 page per label copy) ready for thermal printers on Web, Android, and iOS.
 */
export const generateThermalLabelPdf = async (
  data: ThermalLabelData,
  quantity: number
): Promise<GeneratedThermalPdf> => {
  const copies = Math.max(1, Math.floor(quantity));
  const qrDataUrl = await generateQrDataUrl(data);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [60, 60],
    compress: true,
  });

  const padX = 3.4;
  const rightX = 60 - padX;
  const contentW = rightX - padX;

  const itemName = (data.itemName || 'ITEM').trim().toUpperCase();
  const conservation = data.conservation.trim().toUpperCase();
  const originalExpiry = data.originalExpiry.trim() || '—';
  const manipulationDate = data.manipulationDate.trim() || getTodayDDMMYY();
  const expiryDate = data.expiryDate.trim() || '—';
  const lot = data.lot.trim().toUpperCase() || '—';
  const responsible = data.responsible.trim().toUpperCase() || '—';
  const controlCode = data.controlCode.trim() || '#000000';

  for (let i = 0; i < copies; i += 1) {
    if (i > 0) {
      doc.addPage([60, 60], 'portrait');
    }

    // Pure white background & pure black ink
    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, 60, 60, 'F');
    doc.setTextColor(0, 0, 0);
    doc.setDrawColor(0, 0, 0);

    // Header: Item Name (bold, auto-fit font size)
    let titleFontSize = 13;
    if (itemName.length > 26) titleFontSize = 9.5;
    else if (itemName.length > 18) titleFontSize = 11;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(titleFontSize);
    const titleLines = doc.splitTextToSize(itemName, contentW) as string[];
    const clampedTitleLines = titleLines.slice(0, 2);
    doc.text(clampedTitleLines, padX, 7.2, { lineHeightFactor: 1.08 });

    const titleBottomY = 7.2 + (clampedTitleLines.length - 1) * (titleFontSize * 0.38);

    // Subcategory / Conservation
    if (conservation) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      const subLines = doc.splitTextToSize(conservation, contentW) as string[];
      doc.text(subLines[0] || '', padX, Math.min(titleBottomY + 4.4, 13.8));
    }

    // Divider 1
    const divider1Y = 15.6;
    doc.setLineWidth(0.42);
    doc.line(padX, divider1Y, rightX, divider1Y);

    // Middle dates block
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);

    const row1Y = 20.1;
    const rowStep = 4.3;

    doc.text('VAL. ORIGINAL:', padX, row1Y);
    doc.text(originalExpiry, rightX, row1Y, { align: 'right' });

    doc.text('MANIPULAÇÃO:', padX, row1Y + rowStep);
    doc.text(manipulationDate, rightX, row1Y + rowStep, { align: 'right' });

    doc.text('VALIDADE:', padX, row1Y + rowStep * 2);
    doc.text(expiryDate, rightX, row1Y + rowStep * 2, { align: 'right' });

    // Lot row anchored cleanly above Divider 2
    const divider2Y = 39.8;
    const lotY = 37.6;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text('LOTE:', padX, lotY);

    const lotMaxW = contentW - 11.5;
    let lotFontSize = 7.5;
    doc.setFontSize(lotFontSize);
    if (doc.getTextWidth(lot) > lotMaxW) {
      lotFontSize = 6.5;
      doc.setFontSize(lotFontSize);
    }
    const lotLines = doc.splitTextToSize(lot, lotMaxW) as string[];
    doc.text(lotLines[0] || '—', rightX, lotY, { align: 'right' });

    // Divider 2
    doc.setLineWidth(0.42);
    doc.line(padX, divider2Y, rightX, divider2Y);

    // Bottom section: Left (RESP. + Control code), Right (QR Code)
    const qrSize = 14.8;
    const qrX = rightX - qrSize;
    const qrY = divider2Y + 2.0;

    const leftMaxW = qrX - padX - 2.0;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.0);
    const respText = `RESP.:  ${responsible}`;
    const respLines = (doc.splitTextToSize(respText, leftMaxW) as string[]).slice(0, 2);
    doc.text(respLines, padX, divider2Y + 4.8, { lineHeightFactor: 1.2 });

    // Control code pinned bottom-left
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.text(controlCode, padX, 56.2);

    // Crisp QR Code bottom-right
    doc.addImage(qrDataUrl, 'PNG', qrX, qrY, qrSize, qrSize, undefined, 'FAST');
  }

  const filename = `etiqueta-60x60mm-${slugifyFilename(itemName)}-${copies}un.pdf`;
  const blob = doc.output('blob');
  const file = new File([blob], filename, { type: 'application/pdf' });
  return { blob, file, filename };
};

export const downloadGeneratedPdf = (pdf: GeneratedThermalPdf): void => {
  const url = URL.createObjectURL(pdf.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = pdf.filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
};

export const canSharePdfFiles = (): boolean => {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  if (typeof navigator.canShare === 'function') {
    try {
      const dummy = new File(['%PDF-1.4'], 'test.pdf', { type: 'application/pdf' });
      return navigator.canShare({ files: [dummy] });
    } catch {
      return false;
    }
  }
  return false;
};

// ============================================================
// Web Bluetooth (BLE) ESC/POS 60x60mm Thermal Printer Support
// ============================================================

interface BluetoothRemoteGATTCharacteristicLike {
  properties: {
    write?: boolean;
    writeWithoutResponse?: boolean;
  };
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
  writeValue: (value: BufferSource) => Promise<void>;
}

interface BluetoothRemoteGATTServiceLike {
  getCharacteristics: () => Promise<BluetoothRemoteGATTCharacteristicLike[]>;
}

interface BluetoothRemoteGATTServerLike {
  connected: boolean;
  connect: () => Promise<BluetoothRemoteGATTServerLike>;
  disconnect: () => void;
  getPrimaryServices: () => Promise<BluetoothRemoteGATTServiceLike[]>;
}

interface BluetoothDeviceLike {
  name?: string;
  gatt?: BluetoothRemoteGATTServerLike;
}

interface NavigatorBluetoothLike {
  requestDevice: (options: {
    acceptAllDevices?: boolean;
    optionalServices?: string[];
  }) => Promise<BluetoothDeviceLike>;
}

const COMMON_BLE_THERMAL_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb', // Standard BLE thermal printer service
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2', // Star / ESC-POS / Elgin / Bematech BLE
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // Microchip ISSC serial BLE printers
  '0000ff00-0000-1000-8000-00805f9b34fb', // Generic thermal label printers
  '0000ae30-0000-1000-8000-00805f9b34fb', // Mini thermal BLE printers
  '0000ffe0-0000-1000-8000-00805f9b34fb', // HM-10 serial BLE adapters
];

export const isWebBluetoothSupported = (): boolean => {
  return (
    typeof navigator !== 'undefined' &&
    'bluetooth' in navigator &&
    typeof (navigator as unknown as { bluetooth?: NavigatorBluetoothLike }).bluetooth
      ?.requestDevice === 'function'
  );
};

const loadImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Falha ao carregar QR Code para impressão térmica.'));
    img.src = src;
  });

const wrapCanvasLines = (
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] => {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines.slice(0, maxLines);
};

/**
 * Renders the exact 60x60mm label into a 384x384px 1-bit ESC/POS GS v 0 raster command buffer
 * compatible with 58/60mm 203 DPI Bluetooth thermal printers.
 */
const buildEscPosRasterLabelBytes = async (
  data: ThermalLabelData,
  qrDataUrl: string
): Promise<Uint8Array> => {
  const size = 384; // 48 bytes/row (standard 58-60mm thermal print head)
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto gráfico indisponível para renderizar a etiqueta.');

  const scale = size / 60; // px per mm (6.4 px/mm)
  const padX = Math.round(3.4 * scale);
  const rightX = size - padX;
  const contentW = rightX - padX;

  // Solid white canvas
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#000000';
  ctx.strokeStyle = '#000000';
  ctx.textBaseline = 'alphabetic';

  const itemName = (data.itemName || 'ITEM').trim().toUpperCase();
  const conservation = data.conservation.trim().toUpperCase();
  const originalExpiry = data.originalExpiry.trim() || '—';
  const manipulationDate = data.manipulationDate.trim() || getTodayDDMMYY();
  const expiryDate = data.expiryDate.trim() || '—';
  const lot = data.lot.trim().toUpperCase() || '—';
  const responsible = data.responsible.trim().toUpperCase() || '—';
  const controlCode = data.controlCode.trim() || '#000000';

  // Title
  const titlePx = itemName.length > 26 ? 21 : itemName.length > 18 ? 24 : 29;
  ctx.font = `800 ${titlePx}px Arial, Helvetica, sans-serif`;
  ctx.textAlign = 'left';
  const titleLines = wrapCanvasLines(ctx, itemName, contentW, 2);
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, padX, Math.round(7.4 * scale + idx * (titlePx * 1.05)));
  });

  if (conservation) {
    ctx.font = `700 17px Arial, Helvetica, sans-serif`;
    const subY = Math.min(
      Math.round((7.4 * scale) + (titleLines.length - 1) * (titlePx * 1.05) + 27),
      Math.round(13.8 * scale)
    );
    ctx.fillText(conservation.slice(0, 32), padX, subY);
  }

  // Divider 1
  const divider1Y = Math.round(15.6 * scale);
  ctx.fillRect(padX, divider1Y, contentW, 3);

  // Dates
  ctx.font = `700 17px Arial, Helvetica, sans-serif`;
  const row1Y = Math.round(20.1 * scale);
  const rowStep = Math.round(4.3 * scale);

  const drawPair = (label: string, value: string, y: number) => {
    ctx.textAlign = 'left';
    ctx.fillText(label, padX, y);
    ctx.textAlign = 'right';
    ctx.fillText(value, rightX, y);
  };

  drawPair('VAL. ORIGINAL:', originalExpiry, row1Y);
  drawPair('MANIPULAÇÃO:', manipulationDate, row1Y + rowStep);
  drawPair('VALIDADE:', expiryDate, row1Y + rowStep * 2);

  // Lot row
  const lotY = Math.round(37.6 * scale);
  ctx.textAlign = 'left';
  ctx.font = `700 17px Arial, Helvetica, sans-serif`;
  ctx.fillText('LOTE:', padX, lotY);
  ctx.textAlign = 'right';
  const lotMaxW = contentW - Math.round(11.5 * scale);
  if (ctx.measureText(lot).width > lotMaxW) {
    ctx.font = `700 14px Arial, Helvetica, sans-serif`;
  }
  ctx.fillText(lot, rightX, lotY, lotMaxW);

  // Divider 2
  const divider2Y = Math.round(39.8 * scale);
  ctx.fillRect(padX, divider2Y, contentW, 3);

  // QR Code
  const qrSize = Math.round(14.8 * scale);
  const qrX = rightX - qrSize;
  const qrY = divider2Y + Math.round(2.0 * scale);
  const qrImg = await loadImage(qrDataUrl);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);

  // Responsible & Control Code
  const leftMaxW = qrX - padX - 10;
  ctx.textAlign = 'left';
  ctx.font = `700 15px Arial, Helvetica, sans-serif`;
  const respLines = wrapCanvasLines(ctx, `RESP.:  ${responsible}`, leftMaxW, 2);
  respLines.forEach((line, idx) => {
    ctx.fillText(line, padX, divider2Y + Math.round(4.8 * scale) + idx * 19);
  });

  ctx.font = `700 17px Arial, Helvetica, sans-serif`;
  ctx.fillText(controlCode, padX, Math.round(56.2 * scale));

  // Convert RGBA to 1-bit monochrome ESC/POS GS v 0 raster
  const imgData = ctx.getImageData(0, 0, size, size).data;
  const widthBytes = size / 8; // 48
  const rasterData = new Uint8Array(widthBytes * size);

  for (let y = 0; y < size; y += 1) {
    for (let xByte = 0; xByte < widthBytes; xByte += 1) {
      let byteVal = 0;
      for (let bit = 0; bit < 8; bit += 1) {
        const x = xByte * 8 + bit;
        const idx = (y * size + x) * 4;
        const luminance =
          0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
        if (luminance < 160) {
          byteVal |= 1 << (7 - bit);
        }
      }
      rasterData[y * widthBytes + xByte] = byteVal;
    }
  }

  // ESC @ (init), GS v 0 m xL xH yL yH, raster, ESC d 3 (feed), GS V 66 0 (cut/tear)
  const header = new Uint8Array([
    0x1b, 0x40,
    0x1d, 0x76, 0x30, 0x00,
    widthBytes & 0xff, (widthBytes >> 8) & 0xff,
    size & 0xff, (size >> 8) & 0xff,
  ]);
  const footer = new Uint8Array([0x1b, 0x64, 0x03, 0x1d, 0x56, 0x42, 0x00]);

  const full = new Uint8Array(header.length + rasterData.length + footer.length);
  full.set(header, 0);
  full.set(rasterData, header.length);
  full.set(footer, header.length + rasterData.length);
  return full;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const printThermalLabelBluetooth = async (
  data: ThermalLabelData,
  quantity: number,
  onStatus?: (message: string) => void
): Promise<string> => {
  if (!isWebBluetoothSupported()) {
    throw new Error(
      'Bluetooth BLE direto não está disponível neste navegador. Use "Compartilhar PDF" ou "Imprimir Etiqueta".'
    );
  }

  const copies = Math.max(1, Math.floor(quantity));
  const bluetooth = (navigator as unknown as { bluetooth: NavigatorBluetoothLike }).bluetooth;

  onStatus?.('Selecione a impressora térmica Bluetooth...');
  const device = await bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: COMMON_BLE_THERMAL_SERVICES,
  });

  if (!device.gatt) {
    throw new Error('A impressora selecionada não suporta conexão GATT Bluetooth (BLE).');
  }

  onStatus?.(`Conectando a ${device.name || 'impressora térmica'}...`);
  const server = await device.gatt.connect();

  try {
    const services = await server.getPrimaryServices();
    let writableChar: BluetoothRemoteGATTCharacteristicLike | null = null;

    for (const service of services) {
      try {
        const chars = await service.getCharacteristics();
        for (const ch of chars) {
          if (ch.properties.writeWithoutResponse || ch.properties.write) {
            writableChar = ch;
            break;
          }
        }
        if (writableChar) break;
      } catch {
        // Ignore restricted service and continue searching
      }
    }

    if (!writableChar) {
      throw new Error(
        'Nenhum canal de impressão gravável encontrado na impressora BLE. Tente enviar o PDF 60x60mm pelo app da impressora.'
      );
    }

    const qrDataUrl = await generateQrDataUrl(data);
    const labelBytes = await buildEscPosRasterLabelBytes(data, qrDataUrl);
    const chunkSize = 100;

    for (let copyIndex = 0; copyIndex < copies; copyIndex += 1) {
      onStatus?.(
        `Imprimindo etiqueta ${copyIndex + 1} de ${copies} via Bluetooth...`
      );
      for (let offset = 0; offset < labelBytes.length; offset += chunkSize) {
        const chunk = labelBytes.slice(offset, offset + chunkSize);
        if (
          writableChar.properties.writeWithoutResponse &&
          typeof writableChar.writeValueWithoutResponse === 'function'
        ) {
          await writableChar.writeValueWithoutResponse(chunk);
        } else {
          await writableChar.writeValue(chunk);
        }
        await sleep(12);
      }
      if (copyIndex < copies - 1) {
        await sleep(220);
      }
    }

    return `${copies} ${copies === 1 ? 'etiqueta enviada' : 'etiquetas enviadas'} para ${
      device.name || 'impressora Bluetooth'
    }!`;
  } finally {
    try {
      if (server.connected) server.disconnect();
    } catch {
      // ignore disconnect errors
    }
  }
};
