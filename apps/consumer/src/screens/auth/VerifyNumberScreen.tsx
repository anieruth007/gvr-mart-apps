import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, PermissionsAndroid, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { colors, radii, shadow, typography, fontFamily } from '@gvr-mart/theme';
import { ScreenContainer } from '../../components/ScreenContainer';
import { Button } from '../../components/Button';
import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../api/client';
import {
  submitTruecallerOtp,
  verifyNumberWithTruecaller,
  type VerificationUpdate,
} from '../../../modules/truecaller-auth';

const NAME_KEY = 'gvrmart.lastName.v1';

type Stage = 'name' | 'starting' | 'missedCall' | 'otp' | 'finishing';

/**
 * Free number verification for people without the Truecaller app: Truecaller either gives the
 * phone a missed call (detected automatically) or sends an OTP. WhatsApp OTP is always one tap away.
 */
export function VerifyNumberScreen({ route, navigation }: any) {
  const { phone } = route.params as { phone: string };
  const phone10 = phone.replace(/^\+91/, '');
  const { loginWithTruecallerToken, sendOtp } = useAuth();

  const [name, setName] = useState('');
  const [stage, setStage] = useState<Stage>('name');
  const [otp, setOtp] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    AsyncStorage.getItem(NAME_KEY).then((saved) => saved && setName(saved));
    return () => {
      mounted.current = false;
    };
  }, []);

  const switchToWhatsApp = async (reason?: string) => {
    setSwitching(true);
    setError(null);
    try {
      const res = await sendOtp(phone);
      navigation.replace('OtpVerify', { phone, devOtp: res.devOtp, channel: res.channel, smsAvailable: res.smsAvailable, notice: reason });
    } catch (e) {
      if (mounted.current) setError(e instanceof ApiError ? e.messages[0] : 'Could not send the code on WhatsApp');
    } finally {
      if (mounted.current) setSwitching(false);
    }
  };

  const onUpdate = (u: VerificationUpdate) => {
    if (!mounted.current) return;
    if (u.stage === 'missedCallInitiated') setStage('missedCall');
    else if (u.stage === 'otpInitiated') setStage('otp');
    else setStage('finishing');
  };

  const start = async () => {
    const trimmed = name.trim();
    const [firstName, ...rest] = trimmed.split(/\s+/);
    setError(null);
    setStage('starting');
    await AsyncStorage.setItem(NAME_KEY, trimmed);

    if (Platform.OS === 'android') {
      // Lets Truecaller detect its missed call. If refused, Truecaller can still fall back to an OTP.
      await PermissionsAndroid.requestMultiple([
        PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE,
        PermissionsAndroid.PERMISSIONS.READ_CALL_LOG,
        PermissionsAndroid.PERMISSIONS.ANSWER_PHONE_CALLS,
      ]).catch(() => undefined);
    }

    try {
      const accessToken = await verifyNumberWithTruecaller(phone10, firstName, rest.join(' ') || firstName, onUpdate);
      if (!mounted.current) return;
      setStage('finishing');
      await loginWithTruecallerToken(phone, accessToken, trimmed);
    } catch (e) {
      if (!mounted.current) return;
      if (e instanceof ApiError) {
        setStage('name');
        setError(e.messages[0]);
      } else {
        // Truecaller couldn't verify this phone (other SIM, no network, etc.): use WhatsApp.
        await switchToWhatsApp("We couldn't verify your number automatically, so we sent a code on WhatsApp.");
      }
    }
  };

  const submitOtp = async () => {
    setError(null);
    setStage('finishing');
    try {
      await submitTruecallerOtp(otp);
    } catch {
      setStage('otp');
      setError('That code did not work. Check it and try again.');
    }
  };

  return (
    <ScreenContainer scroll={false}>
      <Text style={[typography.h1, styles.title]}>Verify your number</Text>
      <Text style={styles.subtitle}>{phone}</Text>

      {stage === 'name' && (
        <>
          <Text style={styles.label}>Your name</Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="e.g. Priya Sharma"
            placeholderTextColor={colors.muted}
            autoCapitalize="words"
            maxLength={80}
            style={styles.input}
          />
          <Text style={styles.hint}>
            We'll verify this number with a free missed call. You don't need to answer it.
          </Text>
          {error && <Text style={styles.error}>{error}</Text>}
          <Button label="Verify number" onPress={start} disabled={name.trim().length < 2} style={{ marginTop: 20 }} />
        </>
      )}

      {(stage === 'starting' || stage === 'missedCall' || stage === 'finishing') && (
        <View style={styles.waitBox}>
          <ActivityIndicator color={colors.blue} />
          <Text style={styles.waitText}>
            {stage === 'missedCall'
              ? "You'll get a missed call in a few seconds. Don't answer it — we'll detect it automatically."
              : stage === 'finishing'
                ? 'Verifying…'
                : 'Starting verification…'}
          </Text>
        </View>
      )}

      {stage === 'otp' && (
        <>
          <Text style={styles.hint}>Enter the code sent to your phone. It's usually filled in automatically.</Text>
          <TextInput
            value={otp}
            onChangeText={(t) => setOtp(t.replace(/\D/g, ''))}
            placeholder="••••••"
            placeholderTextColor={colors.muted}
            keyboardType="number-pad"
            maxLength={6}
            style={styles.otpInput}
          />
          {error && <Text style={styles.error}>{error}</Text>}
          <Button label="Verify & Continue" onPress={submitOtp} disabled={otp.length < 4} style={{ marginTop: 20 }} />
        </>
      )}

      <TouchableOpacity style={styles.altRow} onPress={() => switchToWhatsApp()} disabled={switching}>
        <Ionicons name="logo-whatsapp" size={16} color={colors.blueDeep} />
        <Text style={styles.altText}>{switching ? 'Sending code…' : 'Get a code on WhatsApp instead'}</Text>
      </TouchableOpacity>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  title: { marginTop: 40, marginBottom: 6 },
  subtitle: { fontFamily: fontFamily.bodyBold, fontSize: 14, color: colors.inkSoft, marginBottom: 24 },
  label: { fontSize: 12, fontFamily: fontFamily.bodyExtraBold, color: colors.inkSoft, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.6 },
  input: { backgroundColor: colors.white, borderRadius: radii.md - 2, paddingHorizontal: 16, height: 54, fontFamily: fontFamily.body, fontSize: 16, color: colors.ink, ...shadow.card },
  hint: { fontFamily: fontFamily.body, fontSize: 12.5, color: colors.inkSoft, marginTop: 12, marginBottom: 4, lineHeight: 18 },
  waitBox: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.blueSoft, borderRadius: radii.sm, padding: 16 },
  waitText: { flex: 1, fontFamily: fontFamily.bodyMedium, fontSize: 13, color: colors.blueDeep, lineHeight: 19 },
  otpInput: { backgroundColor: colors.white, borderRadius: radii.md - 2, height: 54, marginTop: 12, textAlign: 'center', fontFamily: fontFamily.headingBold, fontSize: 22, letterSpacing: 8, color: colors.ink, ...shadow.card },
  error: { color: colors.tomato, fontFamily: fontFamily.bodyMedium, fontSize: 12.5, marginTop: 10 },
  altRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 28, paddingVertical: 10 },
  altText: { fontFamily: fontFamily.bodyBold, fontSize: 13, color: colors.blueDeep },
});
