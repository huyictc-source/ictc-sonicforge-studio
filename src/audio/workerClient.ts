let workerInstance: Worker | null = null;
let nextJobId = 1;

function getDspWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (!workerInstance) {
    try {
      workerInstance = new Worker(new URL('./dspWorker.ts', import.meta.url), { type: 'module' });
    } catch {
      return null;
    }
  }
  return workerInstance;
}

export function runAutoPerfectCoreInWorker(
  channels: Float32Array[],
  sampleRate: number,
  options: { deClickAndDePop: boolean; spectralDenoise: boolean; strength: number },
  onProgress?: (p: { stageIndex: number; label: string; percent: number }) => void
): Promise<{ channels: Float32Array[]; plosivesTamed: number; clicksRepaired: number } | null> {
  const worker = getDspWorker();
  if (!worker) return Promise.resolve(null);

  const id = nextJobId++;
  // Copy buffers to safely transfer ownership to Worker without mutating source
  const copies = channels.map((c) => new Float32Array(c));
  const transfer = copies.map((c) => c.buffer);

  return new Promise((resolve) => {
    const onMessage = (e: MessageEvent) => {
      const data = e.data;
      if (data?.id !== id) return;
      if (data.type === 'progress') {
        onProgress?.({ stageIndex: data.stageIndex, label: data.label, percent: data.percent });
      } else if (data.type === 'auto-perfect-done') {
        worker.removeEventListener('message', onMessage);
        resolve({
          channels: data.channels,
          plosivesTamed: data.plosivesTamed,
          clicksRepaired: data.clicksRepaired,
        });
      } else if (data.type === 'error') {
        worker.removeEventListener('message', onMessage);
        resolve(null);
      }
    };
    worker.addEventListener('message', onMessage);
    worker.postMessage(
      {
        type: 'auto-perfect-core',
        id,
        channels: copies,
        sampleRate,
        deClickAndDePop: options.deClickAndDePop,
        spectralDenoise: options.spectralDenoise,
        strength: options.strength,
      },
      transfer
    );
  });
}

export function encodeMp3InWorker(buffer: AudioBuffer, kbps = 320): Promise<Blob | null> {
  const worker = getDspWorker();
  if (!worker) return Promise.resolve(null);

  const id = nextJobId++;
  const left = new Float32Array(buffer.getChannelData(0));
  const right = buffer.numberOfChannels > 1 ? new Float32Array(buffer.getChannelData(1)) : undefined;
  const transfer = right ? [left.buffer, right.buffer] : [left.buffer];

  return new Promise((resolve) => {
    const onMessage = (e: MessageEvent) => {
      const data = e.data;
      if (data?.id !== id) return;
      worker.removeEventListener('message', onMessage);
      if (data.type === 'encode-mp3-done') resolve(data.blob as Blob);
      else resolve(null);
    };
    worker.addEventListener('message', onMessage);
    worker.postMessage(
      { type: 'encode-mp3', id, left, right, sampleRate: buffer.sampleRate, kbps },
      transfer
    );
  });
}
