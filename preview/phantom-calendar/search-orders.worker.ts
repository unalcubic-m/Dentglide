import { searchActiveOrders, type OrderSearchInput, type OrderSearchUpdate } from './search-orders';

self.addEventListener('message', (event: MessageEvent<OrderSearchInput>) => {
  const send = (update: OrderSearchUpdate) => self.postMessage(update);
  try {
    send(searchActiveOrders(event.data, (checked, total) => send({ checked, total })));
  } catch {
    send({ error: 'failed' });
  }
});
