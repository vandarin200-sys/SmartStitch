const { handleOcrPresign, sendJson } = require('../server');

module.exports = async function ocrPresignHandler(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Gunakan POST untuk /api/ocr-presign.' });
    return;
  }
  await handleOcrPresign(req, res);
};
