import { computeBalancedDraft, type BalancedDraftInput, type BalancedDraftMessage } from './balanced-draft';

self.addEventListener('message', ({ data }: MessageEvent<BalancedDraftInput>) => {
  const send = (message: BalancedDraftMessage) => self.postMessage(message);
  try {
    const result = computeBalancedDraft(data, plan => send({ type: 'initial', plan }));
    send({ type: 'complete', ...result });
  } catch {
    send({ type: 'error' });
  }
});
