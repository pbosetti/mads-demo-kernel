-- Spectral 2: correlation. Run it on a number (ar: the AR(2) process
-- x[t] = 0.5 x[t-1] - 0.3 x[t-2] + e[t]). Every 64 samples sig.autocorr
-- reports the autocorrelation (acf) and the partial autocorrelation (pacf)
-- of the last 256 samples, lags in seconds. The PACF cuts off after lag 2,
-- the order of the model (about 0.38 and -0.3), while the ACF decays; ci is
-- the 95% band of white noise. sig.acf and sig.pacf do the same on one array.
accepts = "number"

local ac = sig.autocorr{n = 256, maxlag = 15, hop = 64, fs = 50}

function process(x, t)
  local r = ac:push(x)
  if not r then return nil end
  return { acf = { x = r.lag, y = r.acf }, pacf = { x = r.lag, y = r.pacf }, ci = r.ci }
end
