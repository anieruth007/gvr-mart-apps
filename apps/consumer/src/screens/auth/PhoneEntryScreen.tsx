import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radii, shadow, typography, fontFamily } from '@gvr-mart/theme';
import { ScreenContainer } from '../../components/ScreenContainer';
import { Button } from '../../components/Button';
import { useAuth } from '../../context/AuthContext';
import { ApiError } from '../../api/client';
import {
  authorizeWithTruecaller,
  getTruecallerAvailability,
  type TruecallerAvailability,
} from '../../../modules/truecaller-auth';

export function PhoneEntryScreen({ navigation }: any) {
  const [phone, setPhone] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [truecaller, setTruecaller] = useState<TruecallerAvailability>({ canVerifyNumbers: false, canOneTap: false });
  const [tcLoading, setTcLoading] = useState(false);
  const { sendOtp, loginWithTruecallerCode } = useAuth();

  useEffect(() => {
    getTruecallerAvailability().then(setTruecaller);
  }, []);

  const digits = phone.replace(/\D/g, '');

  const handleTruecaller = async () => {
    setError(null);
    setInfo(null);
    if (!agreed) {
      setError('Please accept the Terms & Conditions and Privacy Policy first.');
      return;
    }
    setTcLoading(true);
    try {
      const result = await authorizeWithTruecaller();
      if (result.type === 'authorized') {
        await loginWithTruecallerCode(result.authorizationCode, result.codeVerifier);
      } else if (result.type === 'verificationRequired') {
        setInfo('Enter your mobile number below and we will verify it.');
      }
      // 'failed' usually means the sheet was dismissed: the number field below still works.
    } catch (e) {
      setError(e instanceof ApiError ? e.messages[0] : 'Truecaller login failed. Please use your mobile number.');
    } finally {
      setTcLoading(false);
    }
  };

  const handleContinue = async () => {
    setError(null);
    const normalized = `+91${digits}`;
    if (truecaller.canVerifyNumbers) {
      // Free verification through Truecaller (missed call or OTP); falls back to WhatsApp there.
      navigation.navigate('VerifyNumber', { phone: normalized });
      return;
    }
    setLoading(true);
    try {
      const res = await sendOtp(normalized);
      navigation.navigate('OtpVerify', { phone: normalized, devOtp: res.devOtp, channel: res.channel, smsAvailable: res.smsAvailable });
    } catch (e) {
      setError(e instanceof ApiError ? e.messages[0] : 'Could not send OTP');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScreenContainer scroll={false}>
      <View style={styles.logoRow}>
        <View style={styles.logoMark}>
          <Text style={styles.logoMarkText}>G</Text>
        </View>
        <Text style={styles.logoText}>
          GVR <Text style={{ color: colors.mango }}>Mart</Text>
        </Text>
      </View>

      <Text style={[typography.h1, styles.title]}>Farm-fresh, delivered in 30 minutes.</Text>
      {truecaller.canOneTap ? (
        <>
          <Button
            label="Continue with Truecaller"
            onPress={handleTruecaller}
            loading={tcLoading}
            style={{ marginBottom: 18 }}
          />
          <View style={styles.dividerRow}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>or use your mobile number</Text>
            <View style={styles.dividerLine} />
          </View>
        </>
      ) : (
        <Text style={styles.subtitle}>Enter your mobile number to continue</Text>
      )}

      <View style={styles.inputRow}>
        <Text style={styles.prefix}>+91</Text>
        <TextInput
          value={phone}
          onChangeText={(t) => setPhone(t.replace(/\D/g, ''))}
          placeholder="98765 43210"
          placeholderTextColor={colors.muted}
          keyboardType="phone-pad"
          maxLength={10}
          style={styles.input}
        />
      </View>

      <TouchableOpacity style={styles.consentRow} onPress={() => setAgreed((v) => !v)} activeOpacity={0.8}>
        <View style={[styles.checkbox, agreed && styles.checkboxChecked]}>
          {agreed && <Ionicons name="checkmark" size={13} color={colors.white} />}
        </View>
        <Text style={styles.consentText}>
          I agree to the{' '}
          <Text style={styles.consentLink} onPress={() => navigation.navigate('Policy', { type: 'terms' })}>
            Terms & Conditions
          </Text>{' '}
          and{' '}
          <Text style={styles.consentLink} onPress={() => navigation.navigate('Policy', { type: 'privacy' })}>
            Privacy Policy
          </Text>
        </Text>
      </TouchableOpacity>

      {info && <Text style={styles.info}>{info}</Text>}
      {error && <Text style={styles.error}>{error}</Text>}

      <Button label="Continue" onPress={handleContinue} loading={loading} disabled={digits.length !== 10 || !agreed} style={{ marginTop: 20 }} />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 40, marginBottom: 36 },
  logoMark: {
    width: 44,
    height: 44,
    borderRadius: 13,
    backgroundColor: colors.blueDeep,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoMarkText: { color: colors.white, fontFamily: fontFamily.headingBold, fontSize: 20 },
  logoText: { fontFamily: fontFamily.headingBold, fontSize: 22, color: colors.blueDeep },
  title: { marginBottom: 8 },
  subtitle: { fontFamily: fontFamily.body, fontSize: 13.5, color: colors.inkSoft, marginBottom: 28 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: radii.md - 2,
    paddingHorizontal: 16,
    height: 54,
    ...shadow.card,
  },
  prefix: { fontFamily: fontFamily.bodyBold, fontSize: 15, color: colors.ink, marginRight: 10 },
  input: { flex: 1, fontFamily: fontFamily.body, fontSize: 16, color: colors.ink },
  info: { color: colors.blueDeep, fontFamily: fontFamily.bodyMedium, fontSize: 12.5, marginTop: 10 },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 18 },
  dividerLine: { flex: 1, height: 1, backgroundColor: colors.border },
  dividerText: { fontFamily: fontFamily.body, fontSize: 12, color: colors.inkSoft },
  error: { color: colors.tomato, fontFamily: fontFamily.bodyMedium, fontSize: 12.5, marginTop: 10 },
  consentRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 20 },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkboxChecked: { backgroundColor: colors.blue, borderColor: colors.blue },
  consentText: { flex: 1, fontFamily: fontFamily.body, fontSize: 12.5, color: colors.inkSoft, lineHeight: 18 },
  consentLink: { fontFamily: fontFamily.bodyBold, color: colors.blueDeep },
});
