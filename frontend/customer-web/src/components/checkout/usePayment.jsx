import { useCallback, useRef, useState } from 'react';
import { CreditCard, ShieldAlert } from 'lucide-react';
import { paymentApi } from '../../services/api';
import { formatPrice } from '../../utils/format';
import { Modal } from '../common/ui';

const RAZORPAY_SRC = 'https://checkout.razorpay.com/v1/checkout.js';

function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const existing = document.querySelector(`script[src="${RAZORPAY_SRC}"]`);
    const s = existing || document.createElement('script');
    s.src = RAZORPAY_SRC;
    s.async = true;
    s.onload = () => resolve(Boolean(window.Razorpay));
    s.onerror = () => resolve(false);
    if (!existing) document.body.appendChild(s);
  });
}

/**
 * Provider-independent online payment flow. The backend decides the provider:
 *   1. POST /payments/create-order  -> { provider, keyId, providerOrderId, amount, ... }
 *   2a. provider "razorpay": open Razorpay Checkout (checkout.js) with the server order id
 *   2b. provider "test" (dev sandbox): show the sandbox gateway; POST /payments/test-gateway/authorize
 *   3. POST /payments/verify with { providerOrderId, providerPaymentId, signature } — the order is only
 *      marked paid after the server verifies the signature. Failures/cancels -> POST /payments/failure.
 * Resolves to { status: 'paid' | 'failed' | 'cancelled', message }.
 */
export function usePayment() {
  const [sandbox, setSandbox] = useState(null); // { order, resolve }
  const [busy, setBusy] = useState(false);
  const guestRef = useRef(null);

  const verify = async (body) => {
    const r = await paymentApi.verify(body, guestRef.current);
    return { status: 'paid', message: 'Payment successful', result: r };
  };

  const pay = useCallback(async ({ orderNumber, guestToken, customer }) => {
    guestRef.current = guestToken || null;
    const po = await paymentApi.createOrder(orderNumber, guestToken);

    if (po.provider === 'razorpay') {
      const ok = await loadRazorpay();
      if (!ok) throw new Error('Could not load the Razorpay checkout. Check your connection and retry.');
      return new Promise((resolve) => {
        let settled = false;
        const done = (v) => { if (!settled) { settled = true; resolve(v); } };
        const rzp = new window.Razorpay({
          key: po.keyId,
          order_id: po.providerOrderId,
          amount: po.amount,
          currency: po.currency,
          name: 'ShopSphere',
          description: `Order ${po.orderNumber}`,
          prefill: { name: po.prefill?.name || customer?.name, email: po.prefill?.email || customer?.email, contact: po.prefill?.contact },
          theme: { color: '#4f46e5' },
          handler: async (resp) => {
            try {
              done(await verify({ providerOrderId: resp.razorpay_order_id, providerPaymentId: resp.razorpay_payment_id, signature: resp.razorpay_signature }));
            } catch (e) {
              done({ status: 'failed', message: e?.response?.data?.message || 'Payment verification failed' });
            }
          },
          modal: {
            ondismiss: async () => {
              if (settled) return;
              await paymentApi.failure({ providerOrderId: po.providerOrderId, reason: 'Checkout closed by customer' }, guestRef.current).catch(() => {});
              done({ status: 'cancelled', message: 'Payment was cancelled' });
            },
          },
        });
        rzp.on('payment.failed', async (resp) => {
          await paymentApi.failure({ providerOrderId: po.providerOrderId, reason: resp?.error?.description || 'Payment failed' }, guestRef.current).catch(() => {});
          done({ status: 'failed', message: resp?.error?.description || 'Payment failed' });
        });
        rzp.open();
      });
    }

    if (po.provider === 'test') {
      return new Promise((resolve) => setSandbox({ order: po, resolve }));
    }
    throw new Error(`Unsupported payment provider: ${po.provider}`);
  }, []);

  const finishSandbox = async (outcome) => {
    const { order, resolve } = sandbox;
    setBusy(true);
    try {
      if (outcome === 'cancel') {
        await paymentApi.failure({ providerOrderId: order.providerOrderId, reason: 'Checkout closed by customer' }, guestRef.current).catch(() => {});
        resolve({ status: 'cancelled', message: 'Payment was cancelled' });
      } else {
        const r = await paymentApi.testAuthorize({ providerOrderId: order.providerOrderId, outcome }, guestRef.current);
        if (r.ok) resolve(await verify({ providerOrderId: r.providerOrderId, providerPaymentId: r.providerPaymentId, signature: r.signature }));
        else resolve({ status: 'failed', message: r.error || 'Payment declined' }); // backend already recorded the failure
      }
    } catch (e) {
      resolve({ status: 'failed', message: e?.response?.data?.message || 'Payment failed' });
    } finally {
      setBusy(false);
      setSandbox(null);
    }
  };

  const sandboxModal = (
    <Modal open={Boolean(sandbox)} onClose={() => !busy && finishSandbox('cancel')} title="Test payment gateway" size="max-w-md">
      {sandbox && (
        <div className="space-y-4 p-5">
          <div className="flex gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
            <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
            <p>This is the development sandbox (PAYMENT_PROVIDER=test). No real money moves. In production the Razorpay checkout opens here instead.</p>
          </div>
          <div className="rounded-xl border border-slate-200 p-4 text-sm">
            <p className="text-slate-500">Order {sandbox.order.orderNumber}</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">{formatPrice(sandbox.order.amount)}</p>
            <p className="mt-1 text-xs text-slate-400">Gateway order {sandbox.order.providerOrderId}</p>
          </div>
          <div className="grid gap-2">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => finishSandbox('success')}><CreditCard className="h-4 w-4" aria-hidden="true" /> Simulate successful payment</button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => finishSandbox('failure')}>Simulate card decline</button>
            <button type="button" className="btn-ghost" disabled={busy} onClick={() => finishSandbox('cancel')}>Cancel payment</button>
          </div>
        </div>
      )}
    </Modal>
  );

  return { pay, sandboxModal };
}
