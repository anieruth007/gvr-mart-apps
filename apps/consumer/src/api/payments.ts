import { Platform } from 'react-native';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import type { PaymentConfigDto, PaymentStatusDto } from '@gvr-mart/shared-types';
import { api } from './client';

interface StartPaymentResponse {
  alreadyPaid: boolean;
  orderId: string;
  checkoutUrl?: string;
}

export function getPaymentConfig() {
  return api.get<PaymentConfigDto>('/payments/config');
}

export function getPaymentStatus(orderId: string) {
  return api.get<PaymentStatusDto>(`/payments/orders/${orderId}/status`);
}

// Where Razorpay's hosted page sends the shopper back to. Native builds use the gvrmart:// deep
// link (exp:// in Expo Go); on web the popup returns to this same origin and closes itself.
function returnUrl() {
  if (Platform.OS === 'web') return `${window.location.origin}/`;
  return Linking.createURL('payment-result');
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Opens Razorpay's checkout for an unpaid online order and resolves with the final payment state.
 * The backend, not the browser redirect, decides whether the order is paid: after the browser
 * closes we ask the backend (which checks with Razorpay) a few times before giving up.
 */
export async function payForOrder(orderId: string): Promise<PaymentStatusDto> {
  const redirect = returnUrl();
  const start = await api.post<StartPaymentResponse>(`/payments/orders/${orderId}/start`, { returnUrl: redirect });

  if (!start.alreadyPaid && start.checkoutUrl) {
    await WebBrowser.openAuthSessionAsync(start.checkoutUrl, redirect);
  }

  let status = await getPaymentStatus(orderId);
  // A successful payment can take a moment to show up on Razorpay's side; poll briefly.
  for (let i = 0; i < 4 && status.status === 'AWAITING_PAYMENT'; i++) {
    await sleep(1500);
    status = await getPaymentStatus(orderId);
  }
  return status;
}
