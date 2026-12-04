import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { colors, radii, shadow, typography, fontFamily } from '@gvr-mart/theme';
import { ScreenContainer } from '../../components/ScreenContainer';
import { Button } from '../../components/Button';
import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../api/client';

export function OtpVerifyScreen({ route }: any) {
  const { phone, notice } = route.params as {
    phone: string;
    devOtp?: string;
    channel?: 'whatsapp' | 'sms' | 'dev';
    smsAvailable?: boolean;
    notice?: string;
  };
  const [devOtp, setDevOtp] = useState<string | undefined>(route.params?.devOtp);
  const [channel, setChannel] = useState(route.params?.channel ?? 'whatsapp');
  const [smsAvailable, setSmsAvailable] = useState(Boolean(route.params?.smsAvailable));
  const [sendingSms, setSendingSms] = useState(false);
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(30);
  const { verifyOtp, sendOtp } = useAuth();

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const resend = async () => {
    setError(null);
    try {
      const res = await sendOtp(phone, channel === 'sms' ? 'sms' : 'whatsapp');
      setDevOtp(res.devOtp);
      setChannel(res.channel);
      setSmsAvailable(Boolean(res.smsAvailable));
      setResendIn(30);
    } catch (e) {
      setError(e instanceof ApiError ? e.messages[0] : 'Could not resend the code');
    }
  };

  // Available straight away: no need to wait for the WhatsApp resend timer.
  const sendBySms = async () => {
    setError(null);
    setSendingSms(true);
    try {
      const res = await sendOtp(phone, 'sms');
      setChannel(res.channel);
      setSmsAvailable(false);
      setCode('');
      setResendIn(30);
    } catch (e) {
      setError(e instanceof ApiError ? e.messages[0] : 'Could not send the SMS');
    } finally {
      setSendingSms(false);
    }
  };

  const handleVerify = async () => {
    setError(null);
    setLoading(true);
    try {
      await verifyOtp(phone, code);
    } catch (e) {
      setError(e instanceof ApiError ? e.messages[0] : 'Could not verify OTP');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScreenContainer scroll={false}>
      <Text style={[typography.h1, styles.title]}>Verify your number</Text>
      {notice && <Text style={styles.notice}>{notice}</Text>}
      <Text style={styles.subtitle}>
        {devOtp
          ? `Enter the code for ${phone}`
          : `Enter the 6-digit code we sent ${channel === 'sms' ? 'by SMS' : 'on WhatsApp'} to ${phone}`}
      </Text>

      {devOtp && (
        <View style={styles.devHint}>
          <Text style={styles.devHintText}>
            Development server — WhatsApp isn't configured. Your code is <Text style={styles.devHintCode}>{devOtp}</Text>
          </Text>
        </View>
      )}

      <TextInput
        value={code}
        onChangeText={(t) => setCode(t.replace(/\D/g, ''))}
        placeholder="••••••"
        placeholderTextColor={colors.muted}
        keyboardType="number-pad"
        autoComplete="sms-otp"
        textContentType="oneTimeCode"
        maxLength={6}
        style={styles.otpInput}
      />

      {error && <Text style={styles.error}>{error}</Text>}

      <Button label="Verify & Continue" onPress={handleVerify} loading={loading} disabled={code.length < 4} style={{ marginTop: 20 }} />

      {smsAvailable && (
        <TouchableOpacity onPress={sendBySms} disabled={sendingSms} style={styles.resendRow}>
          <Text style={styles.resendText}>{sendingSms ? 'Sending SMS…' : "No WhatsApp? Send the code by SMS"}</Text>
        </TouchableOpacity>
      )}

      <TouchableOpacity onPress={resend} disabled={resendIn > 0} style={styles.resendRow}>
        <Text style={[styles.resendText, resendIn > 0 && { color: colors.faint }]}>
          {resendIn > 0 ? `Resend code in ${resendIn}s` : 'Resend code'}
        </Text>
      </TouchableOpacity>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  title: { marginTop: 40, marginBottom: 8 },
  subtitle: { fontFamily: fontFamily.body, fontSize: 13.5, color: colors.inkSoft, marginBottom: 24 },
  notice: { fontFamily: fontFamily.bodyMedium, fontSize: 12.5, color: colors.blueDeep, backgroundColor: colors.blueSoft, borderRadius: radii.sm, padding: 12, marginBottom: 14 },
  resendRow: { alignItems: 'center', marginTop: 18, paddingVertical: 8 },
  resendText: { fontFamily: fontFamily.bodyBold, fontSize: 13, color: colors.blueDeep },
  devHint: { backgroundColor: colors.mangoSoft, borderRadius: radii.sm, padding: 12, marginBottom: 20 },
  devHintText: { fontFamily: fontFamily.body, fontSize: 12.5, color: colors.ink, lineHeight: 18 },
  devHintCode: { fontFamily: fontFamily.bodyExtraBold, color: colors.blueDeep, fontSize: 14 },
  otpInput: {
    backgroundColor: colors.white,
    borderRadius: radii.md - 2,
    height: 54,
    textAlign: 'center',
    fontFamily: fontFamily.headingBold,
    fontSize: 22,
    letterSpacing: 8,
    color: colors.ink,
    ...shadow.card,
  },
  error: { color: colors.tomato, fontFamily: fontFamily.bodyMedium, fontSize: 12.5, marginTop: 10 },
});
