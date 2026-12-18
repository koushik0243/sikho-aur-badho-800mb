import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import apiServiceHandler from '../../service/apiService';
import { currentSession, isSessionOver, saveSession, clearStoredSession } from '../../utils/authSession';

// ---------------------------------------------------------------------------
// User type → dashboard route mapping
// ---------------------------------------------------------------------------
export const USER_TYPE_ROUTES = {
  superadmin: '/superadmin/dashboard',
  creator: '/creator/dashboard',
  organization: '/storeowner/dashboard',
  employee: '/learner/dashboard',
};

// ---------------------------------------------------------------------------
// Async Thunks
// ---------------------------------------------------------------------------

/** Step 1 – Login with phone/email + password */
export const loginUser = createAsyncThunk(
  'auth/loginUser',
  async ({ identifier, password }, { rejectWithValue }) => {
    try {
      const data = await apiServiceHandler('POST', 'user/admin/login', {
        identifier,
        password,
      });
      return data;
    } catch (err) {
      return rejectWithValue(
        err?.message || 'Login failed. Please try again.',
        { statusCode: err?.statusCode ?? null }
      );
    }
  }
);

// Only these responses mean "wrong credentials". Network errors, missing routes (404)
// and server errors (5xx) are not the user's fault and must not count toward lockout.
const CREDENTIAL_FAILURE_STATUSES = [400, 401, 403];

/**
 * Step 2 (super admins) – the 6-digit code emailed after the password. The pending
 * sign-in is named by the challenge token step 1 returned (kept in this slice).
 */
export const verifyOtp = createAsyncThunk(
  'auth/verifyOtp',
  async ({ otp }, { rejectWithValue, getState }) => {
    try {
      const data = await apiServiceHandler('POST', 'user/verify-otp', {
        otp,
        challenge: getState().auth.otpChallenge,
      });
      return data;
    } catch (err) {
      return rejectWithValue(err?.message || 'Invalid code. Please try again.', { restart: Boolean(err?.data?.restart) });
    }
  }
);

/** Resend the sign-in code for the same pending sign-in. */
export const resendOtp = createAsyncThunk(
  'auth/resendOtp',
  async (_, { rejectWithValue, getState }) => {
    try {
      const data = await apiServiceHandler('POST', 'user/resend-otp', {
        challenge: getState().auth.otpChallenge,
      });
      return data;
    } catch (err) {
      return rejectWithValue(err?.message || 'Failed to resend the code.', { restart: Boolean(err?.data?.restart) });
    }
  }
);

/** Forgot password – send reset link */
export const forgotPassword = createAsyncThunk(
  'auth/forgotPassword',
  async ({ identifier }, { rejectWithValue }) => {
    try {
      const data = await apiServiceHandler('POST', 'user/forgot-password', {
        email: identifier,
      });
      return { data, identifier };
    } catch (err) {
      return rejectWithValue(err?.message || 'Failed to send reset link.');
    }
  }
);

/** Set / reset new password (via reset token) */
export const resetPassword = createAsyncThunk(
  'auth/resetPassword',
  async ({ token, newPassword, confirmPassword }, { rejectWithValue }) => {
    try {
      const data = await apiServiceHandler('POST', 'user/reset-password', {
        token,
        newPassword,
        confirmPassword,
      });
      return data;
    } catch (err) {
      return rejectWithValue(err?.message || 'Failed to update password.');
    }
  }
);

/** Welcome screen – activate account (admin-created user sets password) */
export const activateAccount = createAsyncThunk(
  'auth/activateAccount',
  async ({ token, newPassword, confirmPassword }, { rejectWithValue }) => {
    try {
      const data = await apiServiceHandler('POST', 'user/activate-account', {
        token,
        newPassword,
        confirmPassword,
      });
      return data;
    } catch (err) {
      return rejectWithValue(err?.message || 'Failed to activate account.');
    }
  }
);

/** Logout */
export const logoutUser = createAsyncThunk(
  'auth/logoutUser',
  async (_, { rejectWithValue }) => {
    try {
      await apiServiceHandler('POST', 'user/logout', {});
    } catch {
      // logout should always clear local state regardless of API response
    }
  }
);

// ---------------------------------------------------------------------------
// Initial state
// ---------------------------------------------------------------------------
const initialState = {
  // ── Persisted auth data ─────────────────────────────────────────────────
  user: null,
  sessionId: null,    // public id of the sign-in (its tokens are in httpOnly cookies)
  userType: null,
  isAuthenticated: false,
  authReady: false,   // true after rehydrateAuth has run (even if nothing was found)

  // ── Auth screen flow ────────────────────────────────────────────────────
  // Values: 'login' | 'otp' | 'forgotPassword' | 'resetLinkSent' | 'setNewPassword' | 'welcome'
  authView: 'login',

  // ── OTP state (super admin sign-in code) ────────────────────────────────
  otpIdentifier: null,  // where the code was sent, already masked by the server
  otpChallenge: null,   // names the pending sign-in (from step 1)
  notice: null,         // an information message for the current step (not an error)

  // ── Forgot-password state ───────────────────────────────────────────────
  resetIdentifier: null,
  resetToken: null,

  // ── Welcome screen (admin-created account) ──────────────────────────────
  welcomeData: null,

  // ── UI feedback ─────────────────────────────────────────────────────────
  loading: false,
  error: null,
  loginAttempts: 0,
  maxLoginAttempts: 5,
};

const SIGN_IN_INCOMPLETE = 'Sign-in could not be completed. Please try again.';

/**
 * A finished sign-in: the server set the login cookies; keep the user and the sign-in's
 * marker (no token — utils/authSession.js). False when the response carries no session.
 */
function applySignIn(state, flat) {
  const { session, ...user } = flat?.user ?? flat ?? {};
  const marker = saveSession({ ...user, session: session ?? flat?.session });
  if (!marker) {
    state.error = SIGN_IN_INCOMPLETE;
    return false;
  }
  const userType = user.user_type || user.userType || user.role;
  state.user = user;
  state.sessionId = marker.id;
  state.userType = userType;
  state.isAuthenticated = true;
  state.authReady = true;
  state.loginAttempts = 0;
  if (typeof window !== 'undefined') {
    localStorage.setItem('authUser', JSON.stringify(user));
    localStorage.setItem('authUserType', userType || '');
  }
  return true;
}

// A failed sign-in code step: when the server says the pending sign-in is over (expired,
// too many wrong codes), go back to the password step with its message.
function restartOrShowError(state, action) {
  state.loading = false;
  state.error = action.payload;
  if (action.meta?.restart) {
    state.otpChallenge = null;
    state.otpIdentifier = null;
    state.authView = 'login';
  }
}

// ---------------------------------------------------------------------------
// Slice
// ---------------------------------------------------------------------------
const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    setAuthView(state, action) {
      state.authView = action.payload;
      state.error = null;
      state.notice = null;
    },

    setWelcomeData(state, action) {
      state.welcomeData = action.payload;
      state.authView = 'welcome';
    },

    setResetToken(state, action) {
      state.resetToken = action.payload;
      state.authView = 'setNewPassword';
    },

    clearError(state) {
      state.error = null;
    },

    clearAuth(state) {
      Object.assign(state, initialState);
    },

    // The signed-in account changed its own details (e.g. a learner changed their sign-in
    // email): keep the session with the new details. The server renewed its cookies; store
    // the new marker first with renewSession (utils/authSession.js), which also tells the
    // session guard.
    updateSession(state, action) {
      const { user } = action.payload || {};
      if (user) state.user = { ...(state.user || {}), ...user };
      if (user && typeof window !== 'undefined') localStorage.setItem('authUser', JSON.stringify(state.user));
    },

    rehydrateAuth(state) {
      state.authReady = true; // Always mark ready, even when nothing is found
      if (typeof window === 'undefined') return;
      try {
        const session  = currentSession();
        const userRaw  = localStorage.getItem('authUser');
        const userType = localStorage.getItem('authUserType');
        if (!session || !userRaw) return;

        // A login lasts until its end time (no inactivity timeout; reopening the browser
        // keeps it). An ended one is treated as logged out rather than rehydrating a
        // session the server would reject anyway. It is left in storage so the portal's
        // guard (hooks/useAuthGuard.js) can clear it and say "Your session has expired".
        if (isSessionOver(session)) return;

        state.user            = JSON.parse(userRaw);
        state.sessionId       = session.id;
        state.userType        = userType || null;
        state.isAuthenticated = true;
      } catch {
        // Malformed localStorage data — leave state as-is
      }
    },
  },

  extraReducers: (builder) => {
    // ── loginUser ──────────────────────────────────────────────────────────
    builder
      .addCase(loginUser.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(loginUser.fulfilled, (state, action) => {
        state.loading = false;
        // apiService returns response.data directly — action.payload IS the response body
        const res = action.payload;

        // Super admin: right password, now the emailed code (no session yet).
        const step = res?.data ?? res;
        // Right password, but someone else set it (QA C7): choose your own first, then sign in.
        if (step?.passwordChangeRequired) {
          state.resetToken = step.resetToken;
          state.notice = res?.message || null;
          state.loginAttempts = 0;
          state.authView = 'setNewPassword';
          return;
        }
        if (step?.requiresOtp) {
          state.otpIdentifier = step.sentTo || null;
          state.otpChallenge = step.challenge;
          state.loginAttempts = 0;
          state.authView = 'otp';
          return;
        }

        if (res?.isNewAccount) {
          state.welcomeData = {
            name: res.name,
            store: res.store,
            role: res.role,
            plan: res.plan,
            activationToken: res.activationToken,
          };
          state.authView = 'welcome';
          return;
        }

        // API returns a flat object: { _id, name, email, user_type, session: { id, expiresAt } }
        applySignIn(state, res?.data ?? res);
      })
      .addCase(loginUser.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
        if (CREDENTIAL_FAILURE_STATUSES.includes(action.meta?.statusCode)) {
          state.loginAttempts += 1;
        }
      });

    // ── verifyOtp ──────────────────────────────────────────────────────────
    builder
      .addCase(verifyOtp.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(verifyOtp.fulfilled, (state, action) => {
        state.loading = false;
        const res = action.payload;
        const flat = res?.data ?? res;
        state.otpChallenge = null;
        // The password used no longer meets the super admin rules: set a new one, then sign in.
        if (flat?.passwordChangeRequired) {
          state.resetToken = flat.resetToken;
          state.notice = res?.message || null;
          state.otpIdentifier = null;
          state.authView = 'setNewPassword';
          return;
        }
        if (applySignIn(state, flat)) state.otpIdentifier = null;
      })
      .addCase(verifyOtp.rejected, restartOrShowError);

    // ── resendOtp ──────────────────────────────────────────────────────────
    builder
      .addCase(resendOtp.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(resendOtp.fulfilled, (state, action) => {
        state.loading = false;
        const sentTo = action.payload?.data?.sentTo;
        if (sentTo) state.otpIdentifier = sentTo;
      })
      .addCase(resendOtp.rejected, restartOrShowError);

    // ── forgotPassword ─────────────────────────────────────────────────────
    builder
      .addCase(forgotPassword.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(forgotPassword.fulfilled, (state, action) => {
        state.loading = false;
        state.resetIdentifier = action.payload.identifier;
        state.authView = 'resetLinkSent';
      })
      .addCase(forgotPassword.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      });

    // ── resetPassword ──────────────────────────────────────────────────────
    builder
      .addCase(resetPassword.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(resetPassword.fulfilled, (state) => {
        state.loading = false;
        state.authView = 'login';
        state.resetIdentifier = null;
        state.resetToken = null;
        state.notice = 'Your password has been changed. Sign in with your new password.';
      })
      .addCase(resetPassword.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      });

    // ── activateAccount ────────────────────────────────────────────────────
    builder
      .addCase(activateAccount.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(activateAccount.fulfilled, (state, action) => {
        state.loading = false;
        const res = action.payload;
        if (applySignIn(state, res?.data ?? res)) state.welcomeData = null;
      })
      .addCase(activateAccount.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      });

    // ── logoutUser ─────────────────────────────────────────────────────────
    builder.addCase(logoutUser.fulfilled, (state) => {
      clearStoredSession();
      Object.assign(state, initialState);
    });
  },
});

// ---------------------------------------------------------------------------
// Actions & Selectors
// ---------------------------------------------------------------------------
export const { setAuthView, setWelcomeData, setResetToken, clearError, clearAuth, rehydrateAuth, updateSession } =
  authSlice.actions;

export const selectAuth = (state) => state.auth;
export const selectIsAuthenticated = (state) => state.auth.isAuthenticated;
export const selectAuthReady = (state) => state.auth.authReady;
export const selectUser = (state) => state.auth.user;
export const selectUserType = (state) => state.auth.userType;
export const selectAuthView = (state) => state.auth.authView;
export const selectAuthLoading = (state) => state.auth.loading;
export const selectAuthError = (state) => state.auth.error;
export const selectLoginAttempts = (state) => state.auth.loginAttempts;
export const selectMaxLoginAttempts = (state) => state.auth.maxLoginAttempts;
export const selectOtpIdentifier = (state) => state.auth.otpIdentifier;
export const selectAuthNotice = (state) => state.auth.notice;
export const selectResetToken = (state) => state.auth.resetToken;
export const selectResetIdentifier = (state) => state.auth.resetIdentifier;
export const selectWelcomeData = (state) => state.auth.welcomeData;
export const selectDashboardRoute = (state) =>
  USER_TYPE_ROUTES[state.auth.userType] ?? '/login';

export default authSlice.reducer;
