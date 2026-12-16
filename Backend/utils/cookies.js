const ACCESS_TOKEN_MAX_AGE_MS = 15 * 60 * 1000; // 15 minutes
const REFRESH_TOKEN_MAX_AGE_MS = 7 * 24 * 3600 * 1000; // 7 days

/**
 * Computes consistent cookie options for both setting and clearing auth cookies.
 * Enables `secure` in HTTPS production environments while keeping local HTTP dev working.
 */
function getCookieOptions(maxAgeMs) {
  const baseUrl = process.env.BASE_URL || "";
  const isLocalHttp = baseUrl.startsWith("http://localhost") || baseUrl.startsWith("http://127.0.0.1");
  const isSecure =
    baseUrl.startsWith("https://") ||
    (process.env.NODE_ENV === "production" && !isLocalHttp);

  const options = {
    httpOnly: true,
    secure: isSecure,
    sameSite: "lax",
    path: "/",
  };

  if (typeof maxAgeMs === "number") {
    options.maxAge = maxAgeMs;
  }

  return options;
}

/**
 * Sets HTTP-only access and refresh token cookies with matching production flags.
 */
function setAuthCookies(res, accessToken, refreshToken) {
  res.cookie("token", accessToken, getCookieOptions(ACCESS_TOKEN_MAX_AGE_MS));
  res.cookie("refreshToken", refreshToken, getCookieOptions(REFRESH_TOKEN_MAX_AGE_MS));
}

/**
 * Clears auth cookies using the exact same attributes used when setting them.
 */
function clearAuthCookies(res) {
  const clearOpts = getCookieOptions();
  res.clearCookie("token", clearOpts);
  res.clearCookie("refreshToken", clearOpts);
}

module.exports = {
  getCookieOptions,
  setAuthCookies,
  clearAuthCookies,
};
