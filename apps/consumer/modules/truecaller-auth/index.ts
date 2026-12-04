import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

type EventSubscription = { remove(): void };

export type AuthorizeResult =
  | { type: 'authorized'; authorizationCode: string; codeVerifier: string }
  | { type: 'verificationRequired' }
  | { type: 'failed'; code?: number; message?: string };

export type VerificationUpdate =
  | { stage: 'missedCallInitiated'; ttl?: string }
  | { stage: 'missedCallReceived' }
  | { stage: 'otpInitiated'; channel: 'sms' | 'im'; ttl?: string }
  | { stage: 'otpReceived' };

interface NativeTruecaller {
  initialize(): Promise<boolean>;
  authorize(): Promise<AuthorizeResult>;
  verifyNumber(phone: string, firstName: string, lastName: string): Promise<string>;
  submitOtp(otp: string): Promise<void>;
  addListener(event: 'onVerificationUpdate', listener: (e: VerificationUpdate) => void): EventSubscription;
}

// Android builds only. Absent on iOS, web and Expo Go, where the app goes straight to WhatsApp OTP.
const native = Platform.OS === 'android' ? requireOptionalNativeModule<NativeTruecaller>('TruecallerAuth') : null;

export interface TruecallerAvailability {
  /** Native module present: missed-call/OTP verification of Indian numbers can be attempted. */
  canVerifyNumbers: boolean;
  /** Truecaller app installed and signed in: one-tap consent is available. */
  canOneTap: boolean;
}

let availability: Promise<TruecallerAvailability> | null = null;

export function getTruecallerAvailability(): Promise<TruecallerAvailability> {
  if (!native) return Promise.resolve({ canVerifyNumbers: false, canOneTap: false });
  if (!availability) {
    const timeout = new Promise<boolean | null>((resolve) => setTimeout(() => resolve(null), 6000));
    availability = Promise.race([native.initialize(), timeout])
      .then((usable) => ({ canVerifyNumbers: usable !== null, canOneTap: usable === true }))
      .catch(() => ({ canVerifyNumbers: false, canOneTap: false }));
  }
  return availability;
}

export function authorizeWithTruecaller(): Promise<AuthorizeResult> {
  if (!native) return Promise.resolve({ type: 'failed', message: 'Truecaller is not available on this device' });
  return native.authorize();
}

/** Resolves with an access token for the backend. `phone10` is the 10-digit number without +91. */
export function verifyNumberWithTruecaller(
  phone10: string,
  firstName: string,
  lastName: string,
  onUpdate: (u: VerificationUpdate) => void,
): Promise<string> {
  if (!native) return Promise.reject(new Error('Truecaller is not available on this device'));
  const sub = native.addListener('onVerificationUpdate', onUpdate);
  return native.verifyNumber(phone10, firstName, lastName).finally(() => sub.remove());
}

export function submitTruecallerOtp(otp: string) {
  if (!native) return Promise.reject(new Error('Truecaller is not available on this device'));
  return native.submitOtp(otp);
}
