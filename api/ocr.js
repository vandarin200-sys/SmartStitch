const { handleOcrProcess, sendJson } = require('../server');

module.exports = async function ocrHandler(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Gunakan POST untuk /api/ocr.' });
    return;
  }
  await handleOcrProcess(req, res);
};
