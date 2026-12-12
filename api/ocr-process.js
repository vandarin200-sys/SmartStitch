const { handleOcrProcess, sendJson } = require('../server');

module.exports = async function ocrProcessHandler(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Gunakan POST untuk /api/ocr-process.' });
    return;
  }
  await handleOcrProcess(req, res);
};
