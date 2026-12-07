const errorCodes = {
  unsupported_type: 'unsupported_format',
  parse_failed: 'invalid_document',
  invalid_file: 'invalid_document',
  empty_document: 'no_extractable_text',
  invalid_query: 'invalid_request',
  invalid_space: 'invalid_request',
};

const messages = {
  unsupported_format: ['This file format is not supported. Choose a supported format.', '暂不支持此文件格式，请选择支持的格式。'],
  file_too_large: ['The file exceeds the size or page limit. Split it and try again.', '文件超过大小或页数限制，请拆分后重新上传。'],
  invalid_document: ['The file could not be read. Check it or upload a fresh copy.', '无法读取文档，请检查文件或重新上传。'],
  no_extractable_text: ['No text could be extracted. Upload a copy with selectable text.', '未提取到可索引的文本，请上传可选中文字的版本。'],
  encrypted_document: ['The document is encrypted. Upload an unlocked copy.', '文档已加密，请上传解除加密的版本。'],
  ocr_required: ['Some pages require OCR. Upload a copy with selectable text.', '文件含有需要 OCR 的页面，请上传可选中文字的版本。'],
  invalid_request: ['Some request values are invalid. Check the inputs and try again.', '请求参数无效，请检查输入后重试。'],
  upload_expired: ['The file link expired or is inaccessible. Upload the file again.', '文件引用已过期或无法访问，请重新上传。'],
  access_denied: ['This connection cannot access the requested space or file.', '当前连接无法访问该知识空间或文件。'],
  job_not_found: ['Import task not found. Check the task ID and the connected account.', '找不到导入任务，请核对任务 ID 和连接的账号。'],
  source_unavailable: ['The file could not be fetched. Upload it again or retry later.', '无法读取文件来源，请重新上传或稍后重试。'],
  idempotency_conflict: ['This request key belongs to a different import. Use a new key for different files.', '此请求键已用于其他导入，选择不同文件时请使用新请求键。'],
  model_unavailable: ['The local model is unavailable. Check the model files and retry.', '本地模型不可用，请检查模型文件后重试。'],
  storage_error: ['The service could not complete the request. Check the service logs and retry.', '服务未能完成请求，请检查服务日志后重试。'],
};

const retryableErrors = new Set(['upload_expired', 'source_unavailable', 'model_unavailable', 'storage_error']);

export function taskError(code) {
  return Object.assign(new Error(code), { code });
}

export function localizeError(error, language) {
  const message = Object.hasOwn(messages, error.code) ? messages[error.code][language === 'zh' ? 1 : 0] : error.message;
  return { ...error, message };
}

export function publicError(error, language = 'en') {
  const source = error?.code;
  const mapped = Object.hasOwn(errorCodes, source) ? errorCodes[source] : source;
  const code = Object.hasOwn(messages, mapped) ? mapped : 'storage_error';
  if (code === 'storage_error' || code === 'model_unavailable') console.error(error);
  return localizeError({ code, retryable: retryableErrors.has(code) }, language);
}
