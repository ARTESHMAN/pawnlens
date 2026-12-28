/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/wasm';

const ACI_MODEL_URL = '/models/aci_v3_multitask_int8.onnx';

interface InferRequest {
  id: number;
  boardData: Float32Array;
}

interface InferResponse {
  id: number;
  ok: true;
  rawValue: number;
  policyLogits: Float32Array;
}

interface InferErrorResponse {
  id: number;
  ok: false;
  error: string;
}

let sessionPromise: Promise<ort.InferenceSession> | null = null;
let chain: Promise<unknown> = Promise.resolve();

async function getSession(): Promise<ort.InferenceSession> {
  if (!sessionPromise) {
    ort.env.wasm.wasmPaths = '/ort/';
    ort.env.wasm.numThreads = 1;
    sessionPromise = ort.InferenceSession.create(ACI_MODEL_URL, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    }).catch((err) => {
      sessionPromise = null;
      throw err;
    });
  }
  return sessionPromise;
}

self.onmessage = (event: MessageEvent<InferRequest>) => {
  const { id, boardData } = event.data;
  const runTask = async () => {
    try {
      const session = await getSession();
      const inputTensor = new ort.Tensor('float32', boardData, [1, 18, 8, 8]);
      const inputName = session.inputNames.includes('board_tensor')
        ? 'board_tensor'
        : session.inputNames[0];
      const outputs = await session.run({ [inputName]: inputTensor });

      const valueTensor = outputs.value ?? outputs[session.outputNames[0]];
      const policyTensor = outputs.policy_logits ?? outputs[session.outputNames[1]];
      if (!valueTensor || !policyTensor) {
        throw new Error(`Unexpected ACI v3 outputs: [${Object.keys(outputs).join(', ')}]`);
      }

      const rawValue = Math.max(-1, Math.min(1, Number(valueTensor.data[0] ?? 0)));
      const policySrc = policyTensor.data as Float32Array;
      const policyLogits = new Float32Array(policySrc.length);
      for (let i = 0; i < policySrc.length; i++) {
        policyLogits[i] = Number(policySrc[i]);
      }

      const msg: InferResponse = { id, ok: true, rawValue, policyLogits };
      self.postMessage(msg, [policyLogits.buffer]);
    } catch (err) {
      const msg: InferErrorResponse = {
        id,
        ok: false,
        error: err instanceof Error ? err.message : 'ACI v3 worker inference failed.',
      };
      self.postMessage(msg);
    }
  };

  chain = chain.then(runTask, runTask);
};
