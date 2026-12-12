export interface SampleDocSpec {
  id: string;
  title: string;
  language: string;
  fileName: string;
  description: string;
}

export const SAMPLE_DOCS: SampleDocSpec[] = [
  {
    id: 'centered',
    title: 'Centered Poster & Title',
    language: 'eng',
    fileName: 'sample-centered-poster.png',
    description: 'Centered multi-line typography for auto-alignment & formatting tests.',
  },
  {
    id: 'manga',
    title: 'Comic / Manga Speech Bubbles',
    language: 'eng',
    fileName: 'sample-comic-bubbles.png',
    description: 'Comic panels with centered speech bubbles and halftone shading.',
  },
  {
    id: 'invoice',
    title: 'Commercial Invoice Receipt',
    language: 'eng',
    fileName: 'sample-invoice-receipt.png',
    description: 'Structured numbers, dates, currency symbols, and line items.',
  },
  {
    id: 'indonesian',
    title: 'Dokumen Bahasa Indonesia',
    language: 'ind',
    fileName: 'sample-dokumen-indonesia.png',
    description: 'Paragraf berita & informasi teknis dalam Bahasa Indonesia.',
  },
  {
    id: 'technical',
    title: 'Technical Specification Card',
    language: 'eng',
    fileName: 'sample-technical-spec.png',
    description: 'Mixed uppercase, lowercase, punctuation, and numeric codes.',
  },
];

export function generateSampleImageBlob(sampleId: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1120;
    canvas.height = 680;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      reject(new Error('Canvas unavailable'));
      return;
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (sampleId === 'centered') {
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 3;
      ctx.strokeRect(48, 48, canvas.width - 96, canvas.height - 96);

      ctx.textAlign = 'center';
      const cx = canvas.width / 2;

      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 42px Arial, sans-serif';
      ctx.fillText('ANNUAL DESIGN SYMPOSIUM', cx, 175);

      ctx.font = 'bold 28px Arial, sans-serif';
      ctx.fillStyle = '#334155';
      ctx.fillText('Crafting Calm & Readable Interfaces', cx, 240);

      ctx.font = '24px Arial, sans-serif';
      ctx.fillStyle = '#1E293B';
      ctx.fillText('Saturday, 12 December 2026', cx, 325);
      ctx.fillText('Grand Auditorium Hall · Jakarta', cx, 370);
      ctx.fillText('Open Admission for All Participants', cx, 415);

      ctx.font = 'bold 22px Arial, sans-serif';
      ctx.fillStyle = '#0F172A';
      ctx.fillText('Presented by Nusantara Typography Guild', cx, 520);
      ctx.textAlign = 'left';
    } else if (sampleId === 'manga') {
      // Simulate comic panel background with halftone dots
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(40, 40, 490, 600);
      ctx.fillRect(570, 40, 510, 600);

      ctx.fillStyle = '#94A3B8';
      for (let y = 55; y < 630; y += 16) {
        for (let x = 55; x < 520; x += 16) {
          ctx.beginPath();
          ctx.arc(x, y, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Panel borders
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 6;
      ctx.strokeRect(40, 40, 490, 600);
      ctx.strokeRect(570, 40, 510, 600);

      // Speech Bubble 1 (White oval)
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.ellipse(285, 220, 200, 115, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 28px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('DID YOU HEAR', 285, 195);
      ctx.fillText('WHAT HAPPENED', 285, 232);
      ctx.fillText('AT THE TOWER?!', 285, 269);

      // Speech Bubble 2
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.ellipse(825, 240, 210, 120, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#0F172A';
      ctx.fillText('YES! THE GATE', 825, 215);
      ctx.fillText('OPENED TWENTY', 825, 252);
      ctx.fillText('MINUTES AGO!', 825, 289);

      // Bottom Caption Box
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(620, 480, 410, 110);
      ctx.strokeRect(620, 480, 410, 110);
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 24px Arial, sans-serif';
      ctx.fillText('CHAPTER 14: AWAKENING', 825, 544);

      ctx.textAlign = 'left';
    } else if (sampleId === 'invoice') {
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 2;
      ctx.strokeRect(28, 28, canvas.width - 56, canvas.height - 56);
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 34px Arial, sans-serif';
      ctx.fillText('NORTHSTAR LOGISTICS INVOICE', 72, 100);
      ctx.font = '22px Arial, sans-serif';
      ctx.fillStyle = '#334155';
      ctx.fillText('Invoice No: INV-2026-0842   |   Date: 12 Dec 2026', 72, 152);
      ctx.fillText('Bill To: Nusantara Precision Hardware Ltd.', 72, 194);

      ctx.strokeStyle = '#94A3B8';
      ctx.beginPath();
      ctx.moveTo(72, 232);
      ctx.lineTo(1048, 232);
      ctx.stroke();

      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 22px Arial, sans-serif';
      ctx.fillText('Item Description', 72, 276);
      ctx.fillText('Qty', 640, 276);
      ctx.fillText('Unit Price', 760, 276);
      ctx.fillText('Amount', 930, 276);

      ctx.font = '22px Arial, sans-serif';
      const rows = [
        ['Optical Calibration Plate 300mm', '2', '$145.00', '$290.00'],
        ['Industrial LED Ring Illuminator', '4', '$68.50', '$274.00'],
        ['Anti-Reflective Glass Sheet A4', '10', '$18.00', '$180.00'],
      ];
      rows.forEach((r, idx) => {
        const y = 330 + idx * 54;
        ctx.fillText(r[0], 72, y);
        ctx.fillText(r[1], 640, y);
        ctx.fillText(r[2], 760, y);
        ctx.fillText(r[3], 930, y);
      });

      ctx.strokeStyle = '#0F172A';
      ctx.beginPath();
      ctx.moveTo(640, 515);
      ctx.lineTo(1048, 515);
      ctx.stroke();

      ctx.font = 'bold 26px Arial, sans-serif';
      ctx.fillText('TOTAL DUE: $744.00 USD', 680, 566);
      ctx.font = '19px Arial, sans-serif';
      ctx.fillStyle = '#475569';
      ctx.fillText('Payment Terms: Net 14 Days. Thank you for your business.', 72, 616);
    } else if (sampleId === 'indonesian') {
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 2;
      ctx.strokeRect(28, 28, canvas.width - 56, canvas.height - 56);
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 34px Arial, sans-serif';
      ctx.fillText('ARSIP DIGITAL PEMROSESAN DOKUMEN LOKAL', 72, 102);
      ctx.font = '24px Arial, sans-serif';
      ctx.fillStyle = '#1E293B';
      const lines = [
        'Pengenalan karakter optik (OCR) mengonversi citra dokumen fisik menjadi',
        'teks digital yang dapat disunting, dicari, dan diarsipkan dengan cepat.',
        '',
        'Dengan pemrosesan langsung di peramban pengguna, seluruh berkas gambar',
        'tetap berada di perangkat lokal tanpa diunggah ke server eksternal.',
        '',
        'Nomor Registrasi: DOC-ID/2026/0491',
        'Status Verifikasi: Selesai dan Siap Diunduh (TXT, HTML, DOCX, JSON).',
      ];
      lines.forEach((line, idx) => {
        ctx.fillText(line, 72, 175 + idx * 50);
      });
    } else {
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 2;
      ctx.strokeRect(28, 28, canvas.width - 56, canvas.height - 56);
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 32px Arial, sans-serif';
      ctx.fillText('OPTICAL SCANNER CALIBRATION SPEC #A94', 72, 102);
      ctx.font = '23px Courier New, monospace';
      ctx.fillStyle = '#0F172A';
      const lines = [
        'Model Code   : VSC-4000X (Rev 2.4)',
        'Resolution   : 600 DPI / 24-bit RGB',
        'Threshold    : Adaptive Bradley-Roth (t = 0.15)',
        'Serial Range : SN-882910-Alpha ~ SN-882999-Omega',
        'Checksum     : 9F4C-2B18-77E0-D31A',
        '',
        'Note: Keep glass platen clean prior to batch capture.',
        'Symbols test : ! @ # $ % & * ( ) - _ + = [ ] { } ; : , . / ?',
      ];
      lines.forEach((line, idx) => {
        ctx.fillText(line, 72, 176 + idx * 52);
      });
    }

    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not encode sample PNG.'));
    }, 'image/png');
  });
}
