const { sendJson, MAX_FILES, OCR_MAX_FILES, TOOLS } = require('../server');
const { OCR_MAX_FILE_SIZE } = require('../lib/ocr');

module.exports = function configHandler(req, res) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Gunakan GET untuk /api/config.' });
    return;
  }
  sendJson(res, 200, { files: { max: MAX_FILES }, zipName: { maxLength: 60 }, sliceStart: { maxLength: 9, max: 999999999 }, tools: TOOLS, ocr: Object.assign({}, TOOLS.ocr, { maxFiles: OCR_MAX_FILES, maxFileSize: OCR_MAX_FILE_SIZE }) });
};
