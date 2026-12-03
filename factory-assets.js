const files = ['factory.glb.gz', 'worker-hero.glb.gz', 'factory-layout.json'];
const weights = [0.85, 0.12, 0.03];
const urlFor = name => `./assets/${name}${name.endsWith('.gz') ? '?v=compact1' : ''}`;

async function fetchAsset(url, signal, progress, priority) {
  const response = await fetch(url, { signal, priority });
  if (!response.ok) throw new Error(`无法加载车间资源（${response.status}）`);
  const length = Number(response.headers.get('content-length'));
  if (!response.body || !(length > 0)) return response.arrayBuffer();

  const parts = [];
  let loaded = 0;
  const reader = response.body.getReader();
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      parts.push(chunk.value);
      loaded += chunk.value.byteLength;
      progress(Math.min(0.98, loaded / length));
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  return bytes.buffer;
}

function isGlb(bytes) {
  return bytes.byteLength >= 12 && new DataView(bytes).getUint32(0) === 0x676c5446;
}

async function unpackGlb(bytes, signal) {
  signal.throwIfAborted();
  // A host may send Content-Encoding: gzip, in which case fetch has already decompressed the model.
  if (isGlb(bytes)) return bytes;
  if (bytes.byteLength < 2 || new DataView(bytes).getUint16(0) !== 0x1f8b) {
    throw new Error('车间模型文件格式无效');
  }
  if (typeof DecompressionStream !== 'function') {
    throw new Error('当前浏览器无法解压车间模型，请使用新版浏览器');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'), { signal });
  const model = await new Response(stream).arrayBuffer();
  signal.throwIfAborted();
  if (!isGlb(model)) throw new Error('车间模型解压后格式无效');
  return model;
}

export async function loadFactoryAssets(workerProfile, signal, onProgress, assetUrl = urlFor) {
  const names = files.map((name, index) => index === 1 && workerProfile?.gender === 'female' ? 'worker-hero-female.glb.gz' : name);
  const urls = names.map(name => assetUrl(name));
  const progress = [0, 0, 0];
  const bytes = await Promise.all(urls.map(async (url, index) => {
    const update = value => {
      progress[index] = value;
      if (!signal.aborted) onProgress?.(0.94 * progress.reduce((total, part, piece) => total + part * weights[piece], 0));
    };
    const packed = await fetchAsset(url, signal, update, index === 0 ? 'high' : 'auto');
    const model = names[index].endsWith('.gz') ? await unpackGlb(packed, signal) : packed;
    update(1);
    return model;
  }));
  return { urls, bytes };
}
