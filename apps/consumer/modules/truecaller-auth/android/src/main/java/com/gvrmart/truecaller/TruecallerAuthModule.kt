package com.gvrmart.truecaller

import android.content.Intent
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import com.truecaller.android.sdk.common.TrueException
import com.truecaller.android.sdk.common.VerificationCallback
import com.truecaller.android.sdk.common.VerificationDataBundle
import com.truecaller.android.sdk.common.models.TrueProfile
import com.truecaller.android.sdk.oAuth.CodeVerifierUtil
import com.truecaller.android.sdk.oAuth.TcOAuthCallback
import com.truecaller.android.sdk.oAuth.TcOAuthData
import com.truecaller.android.sdk.oAuth.TcOAuthError
import com.truecaller.android.sdk.oAuth.TcSdk
import com.truecaller.android.sdk.oAuth.TcSdkOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.math.BigInteger
import java.security.SecureRandom

private const val EVENT = "onVerificationUpdate"

/**
 * Bridges Truecaller's OAuth SDK 3.x to JS.
 *
 * - authorize(): one-tap consent for people with the Truecaller app. Resolves with an
 *   authorization code + PKCE verifier that the backend exchanges for the verified number.
 * - verifyNumber(): for everyone else (Indian numbers). Truecaller verifies the number with a
 *   missed call or an OTP and the promise resolves with an access token the backend validates.
 */
class TruecallerAuthModule : Module() {
  private var initialized = false
  private var sdkReady = false
  private val readyWaiters = mutableListOf<Promise>()

  private var authPromise: Promise? = null
  private var oauthState: String? = null
  private var codeVerifier: String? = null
  private var launcher: ActivityResultLauncher<Intent>? = null

  private var verifyPromise: Promise? = null
  private var verifyProfile: TrueProfile? = null

  private val oauthCallback = object : TcOAuthCallback {
    override fun onSdkReady() {
      sdkReady = true
      val usable = safeUsable()
      readyWaiters.forEach { it.resolve(usable) }
      readyWaiters.clear()
    }

    override fun onSuccess(tcOAuthData: TcOAuthData) {
      val promise = authPromise ?: return
      authPromise = null
      if (tcOAuthData.state != oauthState) {
        promise.resolve(mapOf("type" to "failed", "message" to "State mismatch"))
        return
      }
      promise.resolve(
        mapOf(
          "type" to "authorized",
          "authorizationCode" to tcOAuthData.authorizationCode,
          "codeVerifier" to codeVerifier,
        )
      )
    }

    override fun onFailure(tcOAuthError: TcOAuthError) {
      authPromise?.resolve(
        mapOf("type" to "failed", "code" to tcOAuthError.errorCode, "message" to tcOAuthError.errorMessage)
      )
      authPromise = null
    }

    override fun onVerificationRequired(tcOAuthError: TcOAuthError?) {
      // Not a Truecaller user (or they chose another number): the app falls back to verifyNumber().
      authPromise?.resolve(mapOf("type" to "verificationRequired"))
      authPromise = null
    }
  }

  private val verificationCallback = object : VerificationCallback {
    override fun onRequestSuccess(type: Int, bundle: VerificationDataBundle?) {
      val sdk = TcSdk.getInstance()
      when (type) {
        VerificationCallback.TYPE_MISSED_CALL_INITIATED ->
          sendEvent(EVENT, mapOf("stage" to "missedCallInitiated", "ttl" to bundle?.getString(VerificationDataBundle.KEY_TTL)))

        VerificationCallback.TYPE_MISSED_CALL_RECEIVED -> {
          sendEvent(EVENT, mapOf("stage" to "missedCallReceived"))
          verifyProfile?.let { sdk.verifyMissedCall(it, this) }
        }

        VerificationCallback.TYPE_OTP_INITIATED, VerificationCallback.TYPE_IM_OTP_INITIATED ->
          sendEvent(
            EVENT,
            mapOf(
              "stage" to "otpInitiated",
              "channel" to if (type == VerificationCallback.TYPE_IM_OTP_INITIATED) "im" else "sms",
              "ttl" to bundle?.getString(VerificationDataBundle.KEY_TTL),
            )
          )

        VerificationCallback.TYPE_OTP_RECEIVED, VerificationCallback.TYPE_IM_OTP_RECEIVED -> {
          // Read automatically on the device: complete without the user typing it.
          val otp = bundle?.getString(VerificationDataBundle.KEY_OTP)
          sendEvent(EVENT, mapOf("stage" to "otpReceived"))
          val profile = verifyProfile
          if (otp != null && profile != null) sdk.verifyOtp(profile, otp, this)
        }

        VerificationCallback.TYPE_VERIFICATION_COMPLETE ->
          finishVerification(bundle?.getString(VerificationDataBundle.KEY_ACCESS_TOKEN))

        VerificationCallback.TYPE_PROFILE_VERIFIED_BEFORE ->
          finishVerification(bundle?.profile?.accessToken)
      }
    }

    override fun onRequestFailure(type: Int, exception: TrueException) {
      verifyPromise?.reject(
        "ERR_TRUECALLER_VERIFY_${exception.exceptionType}",
        exception.exceptionMessage ?: "Verification failed",
        null,
      )
      verifyPromise = null
    }
  }

  private fun finishVerification(accessToken: String?) {
    val promise = verifyPromise ?: return
    verifyPromise = null
    if (accessToken.isNullOrEmpty()) {
      promise.reject("ERR_TRUECALLER_NO_TOKEN", "Verification finished without an access token", null)
    } else {
      promise.resolve(accessToken)
    }
  }

  private fun safeUsable(): Boolean =
    try {
      TcSdk.getInstance().isOAuthFlowUsable
    } catch (e: RuntimeException) {
      false
    }

  private fun activity(): ComponentActivity =
    appContext.currentActivity as? ComponentActivity
      ?: throw IllegalStateException("No foreground activity")

  override fun definition() = ModuleDefinition {
    Name("TruecallerAuth")
    Events(EVENT)

    /** Initialises the SDK once. Resolves true if the one-tap (Truecaller app) flow is available. */
    AsyncFunction("initialize") { promise: Promise ->
      if (sdkReady) {
        promise.resolve(safeUsable())
        return@AsyncFunction
      }
      readyWaiters.add(promise)
      if (!initialized) {
        initialized = true
        val context = appContext.reactContext ?: throw IllegalStateException("React context lost")
        val options = TcSdkOptions.Builder(context, oauthCallback)
          .sdkOptions(TcSdkOptions.OPTION_VERIFY_ALL_USERS)
          .consentHeadingOption(TcSdkOptions.SDK_CONSENT_HEADING_LOG_IN_TO)
          .loginTextPrefix(TcSdkOptions.LOGIN_TEXT_PREFIX_TO_GET_STARTED)
          .ctaText(TcSdkOptions.CTA_TEXT_CONTINUE)
          .footerType(TcSdkOptions.FOOTER_TYPE_ANOTHER_METHOD)
          .buttonShapeOptions(TcSdkOptions.BUTTON_SHAPE_ROUNDED)
          .build()
        TcSdk.initAsync(options)
      }
    }.runOnQueue(Queues.MAIN)

    /** Shows Truecaller's one-tap consent sheet. */
    AsyncFunction("authorize") { promise: Promise ->
      if (authPromise != null) {
        promise.reject("ERR_TRUECALLER_BUSY", "A Truecaller login is already in progress", null)
        return@AsyncFunction
      }
      val activity = activity()
      val sdk = TcSdk.getInstance()

      val state = BigInteger(130, SecureRandom()).toString(32)
      val verifier = CodeVerifierUtil.generateRandomCodeVerifier()
      val challenge = CodeVerifierUtil.getCodeChallenge(verifier)
      if (challenge == null) {
        promise.resolve(mapOf("type" to "failed", "message" to "Could not create PKCE challenge"))
        return@AsyncFunction
      }
      oauthState = state
      codeVerifier = verifier
      sdk.setOAuthState(state)
      sdk.setOAuthScopes(arrayOf("profile", "phone", "openid"))
      sdk.setCodeChallenge(challenge)

      launcher?.unregister()
      launcher = activity.activityResultRegistry.register(
        "gvrmart_truecaller_oauth",
        ActivityResultContracts.StartActivityForResult(),
      ) { result ->
        TcSdk.getInstance().onActivityResultObtained(activity, result.resultCode, result.data)
      }

      authPromise = promise
      sdk.getAuthorizationCode(activity, launcher!!)
    }.runOnQueue(Queues.MAIN)

    /**
     * Verifies a number for people without the Truecaller app (missed call or OTP, decided by
     * Truecaller). Progress is reported through onVerificationUpdate events.
     */
    AsyncFunction("verifyNumber") { phone: String, firstName: String, lastName: String, promise: Promise ->
      verifyPromise?.reject("ERR_TRUECALLER_CANCELLED", "Superseded by a new verification", null)
      verifyPromise = promise
      verifyProfile = TrueProfile.Builder(firstName, lastName).build()
      try {
        TcSdk.getInstance().requestVerification("IN", phone, verificationCallback, activity())
      } catch (e: RuntimeException) {
        verifyPromise = null
        promise.reject("ERR_TRUECALLER_VERIFY", e.message ?: "Could not start verification", e)
      }
    }.runOnQueue(Queues.MAIN)

    /** Submits an OTP the user typed in (when Truecaller could not read it automatically). */
    AsyncFunction("submitOtp") { otp: String ->
      val profile = verifyProfile ?: throw IllegalStateException("No verification in progress")
      TcSdk.getInstance().verifyOtp(profile, otp, verificationCallback)
    }.runOnQueue(Queues.MAIN)

    OnDestroy {
      launcher?.unregister()
      launcher = null
    }
  }
}
