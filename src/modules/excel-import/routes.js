const express = require('express');
const { ah, flash, forbidden, AppError } = require('../../lib/http');
const { requireRole } = require('../../middleware/rbac');
const svc = require('./service');

const router = express.Router();

// Faqat bitta .xlsx fayl; 5 MB limit. Fayl diskka yozilmaydi.
function receiveExcel(req, res, next) {
  const ct = req.headers['content-type'] || '';
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(ct);
  if (!ct.toLowerCase().startsWith('multipart/form-data') || !boundary) {
    return next(new AppError('Excel fayl multipart/form-data orqali yuborilishi kerak'));
  }
  const marker = Buffer.from(`--${boundary[1] || boundary[2]}`);
  const chunks = [];
  let size = 0;
  let tooLarge = false;
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > 5 * 1024 * 1024 + 65536) { tooLarge = true; return; }
    if (!tooLarge) chunks.push(chunk);
  });
  req.on('end', () => {
    try {
      if (tooLarge || size > 5 * 1024 * 1024 + 65536) throw new AppError('Fayl hajmi 5 MB dan oshmasligi kerak');
      const body = Buffer.concat(chunks);
      let pos = body.indexOf(marker);
      let file = null;
      while (pos >= 0) {
        const start = pos + marker.length + 2;
        const next = body.indexOf(marker, start);
        if (next < 0) break;
        const part = body.subarray(start, next - 2);
        const sep = part.indexOf(Buffer.from('\r\n\r\n'));
        if (sep >= 0) {
          const headers = part.subarray(0, sep).toString('utf8');
          const disposition = /content-disposition:\s*form-data;[^\r\n]*name="([^"]+)"(?:;\s*filename="([^"]*)")?/i.exec(headers);
          if (disposition && disposition[1] === 'excel' && disposition[2]) {
            if (!/\.xlsx$/i.test(disposition[2])) throw new AppError('Faqat .xlsx formatdagi Excel fayl qabul qilinadi');
            file = part.subarray(sep + 4);
            break;
          }
        }
        pos = next;
      }
      if (!file || !file.length) throw new AppError('Excel fayl tanlanmadi');
      // ZIP/XLSX fayllari PK imzosi bilan boshlanadi.
      if (file[0] !== 0x50 || file[1] !== 0x4b) throw new AppError('Yuklangan fayl haqiqiy XLSX fayl emas');
      req.excelBuffer = file;
      next();
    } catch (e) { next(e); }
  });
  req.on('error', next);
}

router.use('/admin/excel-import', requireRole('admin', 'dekanat'));
router.get('/admin/excel-import', (req, res) => res.render('excel-import/index', { title: 'Excel orqali import' }));
router.get('/admin/excel-import/shablon', ah(async (req, res) => {
  const buffer = await svc.makeTemplate();
  res.set({
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': 'attachment; filename="dekanat-import-shablon.xlsx"',
  });
  res.send(Buffer.from(buffer));
}));
router.post('/admin/excel-import/preview', receiveExcel, ah(async (req, res) => {
  const parsed = await svc.parseWorkbook(req.excelBuffer, req.user, req);
  const batchId = await svc.createBatch(req.user.id, parsed);
  res.render('excel-import/preview', {
    title: 'Excel import — tekshiruv', batchId,
    counts: Object.entries(parsed.counts).map(([name, count]) => ({ name, count })),
    errors: parsed.errors, hasErrors: parsed.errors.length > 0,
  });
}));
router.post('/admin/excel-import/:id/confirm', ah(async (req, res) => {
  if (!['admin', 'dekanat'].includes(req.user.role)) throw forbidden();
  try {
    const result = await svc.confirmBatch(req.params.id, req.user, req);
    flash(req, 'ok', `Import yakunlandi: ${result.fakultet} fakultet, ${result.yonalish} yo‘nalish, ${result.guruh} guruh, ${result.talaba} talaba qo‘shildi.`);
    res.redirect('/admin/excel-import');
  } catch (e) {
    if (e.code === '23505') throw new AppError('Import vaqtida takroriy ma’lumot aniqlandi. Excelni yangilab, qayta yuklang.');
    throw e;
  }
}));
module.exports = router;
